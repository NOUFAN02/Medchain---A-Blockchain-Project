import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { Wallet } from "ethers";
import { createApp } from "../../server/app.js";
import { createResultFileStore } from "../../server/resultFiles.js";
import { createMemoryStore } from "../../server/store.js";

/** In-memory stand-in for the on-chain contract state. */
function createFakeChain() {
  const state = { owner: "", hospitals: {}, pending: {}, doctors: {}, connections: {} };
  const lower = (value) => String(value).toLowerCase();
  return {
    state,
    getOwner: async () => state.owner,
    getHospital: async (address) => state.hospitals[lower(address)] || { name: "", isActive: false },
    getPendingHospitalName: async (address) => state.pending[lower(address)] || "",
    getDoctor: async (address) => state.doctors[lower(address)] || null,
    getHospitalDoctors: async (hospital) => Object.values(state.doctors).filter((doctor) => doctor.hospitalAdmin === lower(hospital)),
    getConnection: async (patient, hospital) => {
      const active = Boolean(state.connections[`${lower(patient)}:${lower(hospital)}`]);
      return { requestedAt: 0, expiresAt: active ? 9_999_999_999 : 0, pending: false, active };
    },
    invalidate() {},
  };
}

describe("MedChain API", () => {
  let server;
  let baseUrl;
  let chain;
  let store;
  let resultDirectory;
  let resetEnabled = false;

  const owner = Wallet.createRandom();
  const hospital = Wallet.createRandom();
  const otherHospital = Wallet.createRandom();
  const doctor = Wallet.createRandom();
  const patient = Wallet.createRandom();
  const stranger = Wallet.createRandom();

  async function api(path, { token, method = "GET", body, headers = {} } = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined && !(body instanceof Uint8Array) ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body),
    });
    const type = response.headers.get("content-type") || "";
    const payload = type.includes("json") ? await response.json() : Buffer.from(await response.arrayBuffer());
    return { status: response.status, body: payload };
  }

  async function walletLogin(wallet) {
    const challenge = await api("/api/auth/challenge", { method: "POST", body: { address: wallet.address } });
    assert.equal(challenge.status, 200);
    const signature = await wallet.signMessage(challenge.body.message);
    const login = await api("/api/auth/wallet", { method: "POST", body: { address: wallet.address, nonce: challenge.body.nonce, signature } });
    assert.equal(login.status, 200, JSON.stringify(login.body));
    return login.body;
  }

  async function staffLogin(username, password) {
    const login = await api("/api/auth/staff", { method: "POST", body: { username, password } });
    assert.equal(login.status, 200, JSON.stringify(login.body));
    return login.body;
  }

  before(async () => {
    resultDirectory = await mkdtemp(join(tmpdir(), "medchain-results-"));
    chain = createFakeChain();
    store = createMemoryStore();
    const files = createResultFileStore({ directory: resultDirectory, key: Buffer.alloc(32, 7) });
    const config = {
      uploadsEnabled: false,
      loginRateLimit: 100_000,
      contractAddress: "0x0000000000000000000000000000000000000001",
      get allowDemoReset() { return resetEnabled; },
    };
    ({ server } = createApp({ store, chain, files, config }));
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(resultDirectory, { recursive: true, force: true });
  });

  beforeEach(() => {
    resetEnabled = false;
    for (const name of ["staffAccounts", "patients", "appointments", "orders", "patientCopies"]) store.data[name] = {};
    store.data.audit = [];
    Object.assign(chain.state, {
      owner: owner.address.toLowerCase(),
      hospitals: {
        [hospital.address.toLowerCase()]: { name: "City Hospital", isActive: true },
        [otherHospital.address.toLowerCase()]: { name: "Lake Clinic", isActive: true },
      },
      pending: {},
      doctors: {
        [doctor.address.toLowerCase()]: { name: "Dr. Rao", specialty: "Cardiology", wallet: doctor.address.toLowerCase(), hospitalAdmin: hospital.address.toLowerCase() },
      },
      connections: {},
    });
  });

  describe("authentication", () => {
    it("rejects every HMS route without a session", async () => {
      for (const [method, path] of [["GET", "/api/hms/patients"], ["POST", "/api/hms/reset"], ["GET", "/api/hms/orders"], ["GET", "/api/hms/patient-copies"], ["POST", "/api/hms/staff"]]) {
        const response = await api(path, { method, body: method === "POST" ? {} : undefined });
        assert.equal(response.status, 401, `${method} ${path}`);
      }
    });

    it("routes each wallet to its role", async () => {
      assert.deepEqual((await walletLogin(patient)).session.roles, ["patient"]);
      const hospitalLogin = await walletLogin(hospital);
      assert.equal(hospitalLogin.session.role, "hospital");
      assert.equal(hospitalLogin.session.hospitalName, "City Hospital");
      const doctorLogin = await walletLogin(doctor);
      assert.equal(doctorLogin.session.role, "doctor");
      assert.equal(doctorLogin.session.hospitalAddress, hospital.address.toLowerCase());
      assert.deepEqual((await walletLogin(owner)).session.roles, ["owner", "patient"]);
      chain.state.pending[stranger.address.toLowerCase()] = "New Clinic";
      assert.equal((await walletLogin(stranger)).session.role, "hospital-pending");
    });

    it("refuses reused or mismatched sign-in challenges", async () => {
      const challenge = await api("/api/auth/challenge", { method: "POST", body: { address: patient.address } });
      const signature = await patient.signMessage(challenge.body.message);
      const body = { address: patient.address, nonce: challenge.body.nonce, signature };
      assert.equal((await api("/api/auth/wallet", { method: "POST", body })).status, 200);
      assert.equal((await api("/api/auth/wallet", { method: "POST", body })).status, 401);

      const second = await api("/api/auth/challenge", { method: "POST", body: { address: patient.address } });
      const forged = await stranger.signMessage(second.body.message);
      assert.equal((await api("/api/auth/wallet", { method: "POST", body: { address: patient.address, nonce: second.body.nonce, signature: forged } })).status, 401);
    });

    it("only lets a wallet switch to roles it holds", async () => {
      const { token } = await walletLogin(doctor);
      assert.equal((await api("/api/auth/role", { token, method: "POST", body: { role: "patient" } })).body.role, "patient");
      assert.equal((await api("/api/auth/role", { token, method: "POST", body: { role: "hospital" } })).status, 403);
    });

    it("ends a doctor's session once the doctor is removed on-chain", async () => {
      const { token } = await walletLogin(doctor);
      assert.equal((await api("/api/auth/me", { token })).status, 200);
      delete chain.state.doctors[doctor.address.toLowerCase()];
      assert.equal((await api("/api/auth/me", { token })).status, 401);
    });
  });

  describe("staff accounts", () => {
    it("can only be created by a hospital and cannot be overwritten", async () => {
      const hospitalToken = (await walletLogin(hospital)).token;
      const patientToken = (await walletLogin(patient)).token;
      const account = { username: "lab.anna", password: "lab-password-1", name: "Anna", role: "lab" };
      assert.equal((await api("/api/hms/staff", { token: patientToken, method: "POST", body: account })).status, 403);
      assert.equal((await api("/api/hms/staff", { token: hospitalToken, method: "POST", body: account })).status, 201);
      const otherToken = (await walletLogin(otherHospital)).token;
      const takeover = await api("/api/hms/staff", { token: otherToken, method: "POST", body: { ...account, password: "attacker-pass-1" } });
      assert.equal(takeover.status, 409);
      const login = await staffLogin("lab.anna", "lab-password-1");
      assert.equal(login.session.role, "lab");
      assert.equal(login.session.hospitalAddress, hospital.address.toLowerCase());
      assert.equal((await api("/api/auth/staff", { method: "POST", body: { username: "lab.anna", password: "attacker-pass-1" } })).status, 401);
    });

    it("loses access when the hospital removes the account", async () => {
      const hospitalToken = (await walletLogin(hospital)).token;
      await api("/api/hms/staff", { token: hospitalToken, method: "POST", body: { username: "rx.bob", password: "pharmacy-pass", name: "Bob", role: "pharmacy" } });
      const { token } = await staffLogin("rx.bob", "pharmacy-pass");
      assert.equal((await api("/api/hms/orders", { token })).status, 200);
      assert.equal((await api("/api/hms/staff/rx.bob", { token: hospitalToken, method: "DELETE" })).status, 200);
      assert.equal((await api("/api/hms/orders", { token })).status, 401);
    });
  });

  describe("clinical workflow", () => {
    let hospitalToken;
    let doctorToken;
    let patientToken;
    let labToken;
    let patientRecord;

    beforeEach(async () => {
      hospitalToken = (await walletLogin(hospital)).token;
      doctorToken = (await walletLogin(doctor)).token;
      patientToken = (await walletLogin(patient)).token;
      await api("/api/hms/staff", { token: hospitalToken, method: "POST", body: { username: "lab.anna", password: "lab-password-1", name: "Anna", role: "lab" } });
      labToken = (await staffLogin("lab.anna", "lab-password-1")).token;
      const created = await api("/api/hms/patients", {
        token: hospitalToken,
        method: "POST",
        body: { fullName: "Test Patient", age: 40, place: "Kochi", phone: "000", wallet: patient.address, hospitalAddress: otherHospital.address, approved: true },
      });
      assert.equal(created.status, 201);
      patientRecord = created.body;
    });

    it("derives the hospital from the session and ignores extra fields", async () => {
      assert.equal(patientRecord.hospitalAddress, hospital.address.toLowerCase());
      assert.equal(patientRecord.approved, undefined);
      const patched = await api(`/api/hms/patients/${patientRecord.id}`, {
        token: hospitalToken,
        method: "PATCH",
        body: { wallet: stranger.address, hospitalAddress: otherHospital.address, phone: "111" },
      });
      assert.equal(patched.status, 200);
      assert.equal(patched.body.wallet, patient.address.toLowerCase());
      assert.equal(patched.body.hospitalAddress, hospital.address.toLowerCase());
      assert.equal(patched.body.phone, "111");
    });

    it("keeps hospitals isolated from each other", async () => {
      const otherToken = (await walletLogin(otherHospital)).token;
      assert.deepEqual((await api("/api/hms/patients", { token: otherToken })).body, []);
      assert.equal((await api(`/api/hms/patients/${patientRecord.id}`, { token: otherToken, method: "PATCH", body: { phone: "x" } })).status, 404);
    });

    it("lists the hospital's on-chain doctors to its staff only", async () => {
      assert.equal((await api("/api/hms/doctors", { token: labToken })).body[0].name, "Dr. Rao");
      const otherToken = (await walletLogin(otherHospital)).token;
      assert.deepEqual((await api("/api/hms/doctors", { token: otherToken })).body, []);
      assert.equal((await api("/api/hms/doctors", { token: patientToken })).status, 403);
    });

    it("only assigns doctors registered with the hospital on-chain", async () => {
      const rejected = await api(`/api/hms/patients/${patientRecord.id}`, { token: hospitalToken, method: "PATCH", body: { assignedDoctorWallet: stranger.address } });
      assert.equal(rejected.status, 400);
      const assigned = await api(`/api/hms/patients/${patientRecord.id}`, { token: hospitalToken, method: "PATCH", body: { assignedDoctorWallet: doctor.address } });
      assert.equal(assigned.body.assignedDoctorName, "Dr. Rao");
    });

    it("requires an active on-chain connection before a doctor can see or order", async () => {
      await api(`/api/hms/patients/${patientRecord.id}`, { token: hospitalToken, method: "PATCH", body: { assignedDoctorWallet: doctor.address } });
      assert.deepEqual((await api("/api/hms/patients", { token: doctorToken })).body, []);
      const blocked = await api("/api/hms/orders", { token: doctorToken, method: "POST", body: { type: "lab", patientId: patientRecord.id, items: ["CBC"] } });
      assert.equal(blocked.status, 403);

      chain.state.connections[`${patient.address.toLowerCase()}:${hospital.address.toLowerCase()}`] = true;
      assert.equal((await api("/api/hms/patients", { token: doctorToken })).body.length, 1);
      const order = await api("/api/hms/orders", { token: doctorToken, method: "POST", body: { type: "lab", patientId: patientRecord.id, items: ["CBC"], doctorWallet: stranger.address } });
      assert.equal(order.status, 201);
      assert.equal(order.body.doctorWallet, doctor.address.toLowerCase());
    });

    it("encrypts lab result files at rest and limits who can download them", async () => {
      await api(`/api/hms/patients/${patientRecord.id}`, { token: hospitalToken, method: "PATCH", body: { assignedDoctorWallet: doctor.address } });
      chain.state.connections[`${patient.address.toLowerCase()}:${hospital.address.toLowerCase()}`] = true;
      const order = (await api("/api/hms/orders", { token: doctorToken, method: "POST", body: { type: "lab", patientId: patientRecord.id, items: ["X-ray chest"] } })).body;

      const plaintext = new TextEncoder().encode("SYNTHETIC-RESULT-CONTENT-123");
      const upload = await api(`/api/hms/orders/${order.id}/result-file`, {
        token: labToken,
        method: "POST",
        body: plaintext,
        headers: { "Content-Type": "application/pdf", "X-File-Name": "result.pdf" },
      });
      assert.equal(upload.status, 201);
      const [stored] = await readdir(resultDirectory);
      const onDisk = await readFile(join(resultDirectory, stored));
      assert.equal(onDisk.includes(Buffer.from("SYNTHETIC-RESULT-CONTENT-123")), false);

      const completed = await api(`/api/hms/orders/${order.id}`, { token: labToken, method: "PATCH", body: { status: "Completed", result: "Normal", doctorWallet: stranger.address } });
      assert.equal(completed.body.doctorWallet, doctor.address.toLowerCase());

      for (const token of [doctorToken, patientToken, labToken]) {
        const download = await api(`/api/hms/orders/${order.id}/result-file`, { token });
        assert.equal(download.status, 200);
        assert.equal(download.body.toString(), "SYNTHETIC-RESULT-CONTENT-123");
      }
      assert.equal((await api(`/api/hms/orders/${order.id}/result-file`)).status, 401);
      const strangerToken = (await walletLogin(stranger)).token;
      assert.equal((await api(`/api/hms/orders/${order.id}/result-file`, { token: strangerToken })).status, 404);

      const copies = await api("/api/hms/patient-copies", { token: patientToken });
      assert.equal(copies.body.length, 1);
      assert.equal(copies.body[0].resultFile.fileName, "result.pdf");
      assert.equal(copies.body[0].resultFile.storageName, undefined);
    });

    it("only lets the patient decide their own copies, once", async () => {
      await api(`/api/hms/patients/${patientRecord.id}`, { token: hospitalToken, method: "PATCH", body: { assignedDoctorWallet: doctor.address } });
      chain.state.connections[`${patient.address.toLowerCase()}:${hospital.address.toLowerCase()}`] = true;
      await api("/api/hms/orders", { token: doctorToken, method: "POST", body: { type: "pharmacy", patientId: patientRecord.id, items: ["Paracetamol 500 mg"] } });
      const [copy] = (await api("/api/hms/patient-copies", { token: patientToken })).body;
      assert.equal(copy.title.startsWith("Prescription"), true);

      const strangerToken = (await walletLogin(stranger)).token;
      assert.equal((await api(`/api/hms/patient-copies/${copy.id}`, { token: strangerToken, method: "PATCH", body: { status: "approved" } })).status, 404);
      assert.equal((await api(`/api/hms/patient-copies/${copy.id}`, { token: patientToken, method: "PATCH", body: { status: "approved" } })).status, 200);
      assert.equal((await api(`/api/hms/patient-copies/${copy.id}`, { token: patientToken, method: "PATCH", body: { status: "rejected" } })).status, 409);
    });

    it("stops staff from editing orders of another department", async () => {
      await api(`/api/hms/patients/${patientRecord.id}`, { token: hospitalToken, method: "PATCH", body: { assignedDoctorWallet: doctor.address } });
      chain.state.connections[`${patient.address.toLowerCase()}:${hospital.address.toLowerCase()}`] = true;
      const rx = (await api("/api/hms/orders", { token: doctorToken, method: "POST", body: { type: "pharmacy", patientId: patientRecord.id, items: ["Ibuprofen"] } })).body;
      assert.equal((await api(`/api/hms/orders/${rx.id}`, { token: labToken, method: "PATCH", body: { status: "Completed" } })).status, 404);
      assert.equal((await api("/api/hms/orders?type=pharmacy", { token: labToken })).body.length, 0);
    });

    it("only resets data when explicitly enabled, and only for that hospital", async () => {
      assert.equal((await api("/api/hms/reset", { token: hospitalToken, method: "POST", body: {} })).status, 403);
      resetEnabled = true;
      const otherToken = (await walletLogin(otherHospital)).token;
      await api("/api/hms/patients", { token: otherToken, method: "POST", body: { fullName: "Other", age: 30, place: "X", phone: "1", wallet: stranger.address } });
      assert.equal((await api("/api/hms/reset", { token: hospitalToken, method: "POST", body: {} })).status, 200);
      assert.equal((await api("/api/hms/patients", { token: hospitalToken })).body.length, 0);
      assert.equal((await api("/api/hms/patients", { token: otherToken })).body.length, 1);
    });
  });
});
