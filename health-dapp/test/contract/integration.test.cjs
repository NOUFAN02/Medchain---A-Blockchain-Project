// End-to-end check of the API against the real MedChain contract running on
// Hardhat's in-process EVM: wallet sign-in roles, staff accounts, and
// connection-gated doctor orders all come from actual on-chain state.
require("@nomicfoundation/hardhat-chai-matchers");
const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const serverModule = (name) => import(pathToFileURL(resolve(__dirname, "../../server", name)).href);

describe("API + MedChain contract integration", function () {
  this.timeout(60_000);
  let server;
  let baseUrl;
  let resultDirectory;
  let medchain;
  let owner;
  let hospital;
  let doctor;
  let patient;

  async function api(path, { token, method = "GET", body } = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json() };
  }

  async function walletLogin(signer) {
    const challenge = await api("/api/auth/challenge", { method: "POST", body: { address: signer.address } });
    const signature = await signer.signMessage(challenge.body.message);
    const login = await api("/api/auth/wallet", { method: "POST", body: { address: signer.address, nonce: challenge.body.nonce, signature } });
    expect(login.status).to.equal(200);
    return login.body;
  }

  before(async () => {
    [owner, hospital, doctor, patient] = await ethers.getSigners();
    medchain = await (await ethers.getContractFactory("MedChain")).deploy();

    const [{ createApp }, { createChainReader }, { createMemoryStore }, { createResultFileStore }] = await Promise.all([
      serverModule("app.js"), serverModule("chain.js"), serverModule("store.js"), serverModule("resultFiles.js"),
    ]);
    const artifact = await hre.artifacts.readArtifact("MedChain");
    // ttlMs: 0 so every request sees the latest block.
    const chain = createChainReader({
      contractAddress: await medchain.getAddress(),
      abi: artifact.abi,
      ttlMs: 0,
      provider: new ethers.BrowserProvider(network.provider),
    });
    resultDirectory = await mkdtemp(join(tmpdir(), "medchain-int-"));
    const files = createResultFileStore({ directory: resultDirectory, key: Buffer.alloc(32, 1) });
    ({ server } = createApp({ store: createMemoryStore(), chain, files, config: { contractAddress: await medchain.getAddress(), loginRateLimit: 10_000 } }));
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((done) => server.close(done));
    await rm(resultDirectory, { recursive: true, force: true });
  });

  it("routes wallets by on-chain role through the whole onboarding flow", async () => {
    expect((await walletLogin(owner)).session.roles).to.deep.equal(["owner", "patient"]);
    expect((await walletLogin(hospital)).session.role).to.equal("patient");

    await medchain.connect(hospital).requestHospitalRegistration("City Hospital");
    const pending = await walletLogin(hospital);
    expect(pending.session.role).to.equal("hospital-pending");
    expect(pending.session.profile.pendingHospitalName).to.equal("City Hospital");

    await medchain.connect(owner).approveHospital(hospital.address);
    const refreshed = await api("/api/auth/refresh", { token: pending.token, method: "POST" });
    expect(refreshed.body.roles).to.include("hospital");

    await medchain.connect(hospital).registerDoctor("Dr. Rao", "Cardiology", doctor.address);
    const doctorLogin = await walletLogin(doctor);
    expect(doctorLogin.session.role).to.equal("doctor");
    expect(doctorLogin.session.hospitalName).to.equal("City Hospital");
  });

  it("gates doctor orders on the real on-chain connection", async () => {
    const hospitalToken = (await walletLogin(hospital)).token;
    const doctorToken = (await walletLogin(doctor)).token;

    const doctors = await api("/api/hms/doctors", { token: hospitalToken });
    expect(doctors.body.map((item) => item.name)).to.deep.equal(["Dr. Rao"]);

    const created = await api("/api/hms/patients", {
      token: hospitalToken,
      method: "POST",
      body: { fullName: "Test Patient", age: 30, place: "Kochi", phone: "000", wallet: patient.address },
    });
    await api(`/api/hms/patients/${created.body.id}`, { token: hospitalToken, method: "PATCH", body: { assignedDoctorWallet: doctor.address } });

    const order = { type: "lab", patientId: created.body.id, items: ["CBC"] };
    expect((await api("/api/hms/orders", { token: doctorToken, method: "POST", body: order })).status).to.equal(403);

    await medchain.connect(hospital).requestConnection(patient.address);
    const listed = await api("/api/hms/patients", { token: hospitalToken });
    expect(listed.body[0].connection.pending).to.equal(true);

    await medchain.connect(patient).approveConnection(hospital.address);
    expect((await api("/api/hms/patients", { token: doctorToken })).body).to.have.length(1);
    expect((await api("/api/hms/orders", { token: doctorToken, method: "POST", body: order })).status).to.equal(201);

    await medchain.connect(patient).revokeConnection(hospital.address);
    expect((await api("/api/hms/orders", { token: doctorToken, method: "POST", body: order })).status).to.equal(403);
    expect((await api("/api/hms/patients", { token: doctorToken })).body).to.have.length(0);
  });

  it("signs a doctor out once the hospital removes them on-chain", async () => {
    const { token } = await walletLogin(doctor);
    expect((await api("/api/auth/me", { token })).status).to.equal(200);
    await medchain.connect(hospital).removeDoctor(doctor.address);
    expect((await api("/api/auth/me", { token })).status).to.equal(401);
  });
});
