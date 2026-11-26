import { randomUUID } from "node:crypto";
import { HttpError, STAFF_ROLES, hashPassword, isWallet } from "./auth.js";

export const LAB_STATUSES = ["Sent", "Sample Collected", "In Analysis", "Completed"];
export const PHARMACY_STATUSES = ["Sent", "Dispensing", "Completed"];
const RESULT_CONTENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf", "application/dicom", "application/octet-stream"]);
const MAX_RESULT_BYTES = 5 * 1024 * 1024;

const lower = (value) => String(value || "").toLowerCase();
const nowIso = () => new Date().toISOString();

function text(value, field, { max = 200, required = false } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) throw new HttpError(400, `${field} is required.`);
    return "";
  }
  if (typeof value !== "string" && typeof value !== "number") throw new HttpError(400, `${field} must be text.`);
  const result = String(value).trim();
  if (required && !result) throw new HttpError(400, `${field} is required.`);
  if (result.length > max) throw new HttpError(400, `${field} must be at most ${max} characters.`);
  return result;
}

function requireRole(session, roles) {
  if (!session) throw new HttpError(401, "Sign in to continue.");
  if (!roles.includes(session.role)) throw new HttpError(403, "Your role cannot perform this action.");
}

function audit(store, session, type, details = {}) {
  store.data.audit.push({
    type,
    hospitalAddress: session.hospitalAddress || null,
    actor: session.address || session.username,
    actorRole: session.role,
    timestamp: nowIso(),
    ...details,
  });
  if (store.data.audit.length > 5000) store.data.audit.splice(0, store.data.audit.length - 5000);
}

function publicResultFile(resultFile) {
  if (!resultFile) return null;
  return { fileName: resultFile.fileName, contentType: resultFile.contentType, size: resultFile.size, uploadedAt: resultFile.uploadedAt };
}

function publicOrder(order) {
  return { ...order, resultFile: publicResultFile(order.resultFile) };
}

function publicCopy(copy) {
  return { ...copy, resultFile: publicResultFile(copy.resultFile) };
}

export function createHmsRoutes({ store, chain, auth, files, config }) {
  const data = store.data;

  function hospitalPatients(hospitalAddress) {
    return Object.values(data.patients).filter((patient) => patient.hospitalAddress === hospitalAddress);
  }

  function findHospitalPatient(session, id) {
    const patient = data.patients[id];
    if (!patient || patient.hospitalAddress !== session.hospitalAddress) throw new HttpError(404, "Patient not found.");
    return patient;
  }

  async function requireHospitalDoctor(hospitalAddress, wallet) {
    if (!isWallet(wallet)) throw new HttpError(400, "A valid doctor wallet is required.");
    const doctor = await chain.getDoctor(wallet.toLowerCase());
    if (!doctor || doctor.hospitalAdmin !== hospitalAddress) throw new HttpError(400, "That doctor is not registered with this hospital on-chain.");
    return doctor;
  }

  async function withConnection(patient, options) {
    const connection = await chain.getConnection(patient.wallet, patient.hospitalAddress, options);
    return { ...patient, connection };
  }

  /** Patients assigned to this doctor whose hospital connection is active on-chain. */
  async function doctorPatients(session, options) {
    const assigned = hospitalPatients(session.hospitalAddress).filter((patient) => patient.assignedDoctorWallet === session.address);
    const enriched = await Promise.all(assigned.map((patient) => withConnection(patient, options)));
    return enriched.filter((patient) => patient.connection.active);
  }

  function createCopy(order, fields) {
    const existing = Object.values(data.patientCopies).find((copy) => copy.sourceId === order.id);
    if (existing) {
      Object.assign(existing, fields, { resultFile: order.resultFile || existing.resultFile || null, updatedAt: nowIso() });
      return existing;
    }
    const id = randomUUID();
    data.patientCopies[id] = {
      id,
      hospitalAddress: order.hospitalAddress,
      patientAddress: order.patientAddress,
      source: order.type,
      sourceId: order.id,
      doctorWallet: order.doctorWallet,
      doctorName: order.doctorName,
      resultFile: order.resultFile || null,
      status: "Pending patient approval",
      createdAt: nowIso(),
      ...fields,
    };
    return data.patientCopies[id];
  }

  function canReadResultFile(session, order) {
    if (!session) return false;
    if (session.role === "patient") return session.address === order.patientAddress;
    if (session.role === "doctor") return session.address === order.doctorWallet && session.hospitalAddress === order.hospitalAddress;
    if (["hospital", "lab"].includes(session.role)) return session.hospitalAddress === order.hospitalAddress;
    return false;
  }

  const routes = [];
  const route = (method, pattern, handler) => routes.push({ method, pattern, handler });

  // ----- Staff accounts (hospital administrator) -----------------------------

  route("GET", /^\/api\/hms\/staff$/, async ({ session }) => {
    requireRole(session, ["hospital"]);
    return Object.values(data.staffAccounts)
      .filter((account) => account.hospitalAddress === session.hospitalAddress)
      .map(({ username, name, role, createdAt }) => ({ username, name, role, createdAt }));
  });

  route("POST", /^\/api\/hms\/staff$/, async ({ session, body }) => {
    requireRole(session, ["hospital"]);
    const username = text(body.username, "Username", { max: 40, required: true });
    if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) throw new HttpError(400, "Usernames use 3-40 letters, numbers, dots, dashes or underscores.");
    const name = text(body.name, "Name", { max: 100, required: true });
    if (!STAFF_ROLES.includes(body.role)) throw new HttpError(400, `Role must be one of: ${STAFF_ROLES.join(", ")}.`);
    if (typeof body.password !== "string" || body.password.length < 10 || body.password.length > 200) {
      throw new HttpError(400, "Staff passwords must be 10-200 characters.");
    }
    const key = username.toLowerCase();
    if (data.staffAccounts[key]) throw new HttpError(409, "That username is already taken.");
    data.staffAccounts[key] = { username, name, role: body.role, hospitalAddress: session.hospitalAddress, createdAt: nowIso(), ...hashPassword(body.password) };
    audit(store, session, "staff_created", { username, role: body.role });
    await store.save();
    return { status: 201, body: { username, name, role: body.role } };
  });

  route("DELETE", /^\/api\/hms\/staff\/([^/]+)$/, async ({ session, params }) => {
    requireRole(session, ["hospital"]);
    const key = decodeURIComponent(params[0]).toLowerCase();
    const account = data.staffAccounts[key];
    if (!account || account.hospitalAddress !== session.hospitalAddress) throw new HttpError(404, "Staff account not found.");
    delete data.staffAccounts[key];
    auth.endStaffSessions(key);
    audit(store, session, "staff_removed", { username: account.username });
    await store.save();
    return { removed: true };
  });

  // ----- Doctor directory (read from the chain) -------------------------------

  route("GET", /^\/api\/hms\/doctors$/, async ({ session, url }) => {
    requireRole(session, ["hospital", "admission", "doctor", "lab", "pharmacy"]);
    return chain.getHospitalDoctors(session.hospitalAddress, { fresh: url.searchParams.get("fresh") === "1" });
  });

  // ----- Patients ------------------------------------------------------------

  route("GET", /^\/api\/hms\/patients$/, async ({ session, url }) => {
    requireRole(session, ["hospital", "admission", "doctor"]);
    const options = { fresh: url.searchParams.get("fresh") === "1" };
    if (session.role === "doctor") return doctorPatients(session, options);
    return Promise.all(hospitalPatients(session.hospitalAddress).map((patient) => withConnection(patient, options)));
  });

  route("POST", /^\/api\/hms\/patients$/, async ({ session, body }) => {
    requireRole(session, ["hospital", "admission"]);
    const fullName = text(body.fullName, "Patient name", { max: 120, required: true });
    const age = Number(body.age);
    if (!Number.isInteger(age) || age < 0 || age > 150) throw new HttpError(400, "Age must be a whole number from 0 to 150.");
    if (!isWallet(body.wallet)) throw new HttpError(400, "A valid patient wallet address is required.");
    const wallet = body.wallet.toLowerCase();
    if (wallet === session.hospitalAddress) throw new HttpError(400, "The hospital wallet cannot be registered as a patient.");
    const patients = hospitalPatients(session.hospitalAddress);
    if (patients.some((patient) => patient.wallet === wallet)) throw new HttpError(409, "This wallet is already registered at this hospital.");
    const mrn = text(body.mrn, "Medical record number", { max: 40 }) || `MRN-${randomUUID().slice(0, 8).toUpperCase()}`;
    if (patients.some((patient) => lower(patient.mrn) === lower(mrn))) throw new HttpError(409, "A patient with this medical record number already exists.");

    const id = randomUUID();
    data.patients[id] = {
      id,
      mrn,
      fullName,
      age,
      place: text(body.place, "Place", { max: 200, required: true }),
      phone: text(body.phone, "Phone", { max: 40, required: true }),
      sex: text(body.sex, "Sex", { max: 40 }),
      insurance: text(body.insurance, "Insurance", { max: 120 }),
      wallet,
      hospitalAddress: session.hospitalAddress,
      assignedDoctorWallet: "",
      assignedDoctorName: "",
      createdAt: nowIso(),
    };
    audit(store, session, "patient_registered", { patientId: id, patientAddress: wallet });
    await store.save();
    return { status: 201, body: data.patients[id] };
  });

  route("PATCH", /^\/api\/hms\/patients\/([^/]+)$/, async ({ session, params, body }) => {
    requireRole(session, ["hospital", "admission"]);
    const patient = findHospitalPatient(session, decodeURIComponent(params[0]));
    const updates = {};
    if ("fullName" in body) updates.fullName = text(body.fullName, "Patient name", { max: 120, required: true });
    if ("age" in body) {
      const age = Number(body.age);
      if (!Number.isInteger(age) || age < 0 || age > 150) throw new HttpError(400, "Age must be a whole number from 0 to 150.");
      updates.age = age;
    }
    if ("place" in body) updates.place = text(body.place, "Place", { max: 200, required: true });
    if ("phone" in body) updates.phone = text(body.phone, "Phone", { max: 40, required: true });
    if ("sex" in body) updates.sex = text(body.sex, "Sex", { max: 40 });
    if ("insurance" in body) updates.insurance = text(body.insurance, "Insurance", { max: 120 });
    if ("assignedDoctorWallet" in body) {
      if (body.assignedDoctorWallet) {
        const doctor = await requireHospitalDoctor(session.hospitalAddress, body.assignedDoctorWallet);
        updates.assignedDoctorWallet = doctor.wallet;
        updates.assignedDoctorName = doctor.name;
      } else {
        updates.assignedDoctorWallet = "";
        updates.assignedDoctorName = "";
      }
    }
    Object.assign(patient, updates, { updatedAt: nowIso() });
    audit(store, session, "patient_updated", { patientId: patient.id, fields: Object.keys(updates) });
    await store.save();
    return withConnection(patient);
  });

  // ----- Appointments ---------------------------------------------------------

  route("GET", /^\/api\/hms\/appointments$/, async ({ session }) => {
    requireRole(session, ["hospital", "admission", "doctor"]);
    return Object.values(data.appointments).filter((appointment) => appointment.hospitalAddress === session.hospitalAddress
      && (session.role !== "doctor" || appointment.doctorWallet === session.address));
  });

  route("POST", /^\/api\/hms\/appointments$/, async ({ session, body }) => {
    requireRole(session, ["hospital", "admission"]);
    const patient = findHospitalPatient(session, text(body.patientId, "Patient", { max: 64, required: true }));
    const doctor = await requireHospitalDoctor(session.hospitalAddress, body.doctorWallet);
    const date = text(body.date, "Date", { max: 10, required: true });
    const time = text(body.time, "Time", { max: 5, required: true });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) throw new HttpError(400, "Use a valid date and time.");
    const id = `APT-${randomUUID().slice(0, 8).toUpperCase()}`;
    data.appointments[id] = {
      id,
      hospitalAddress: session.hospitalAddress,
      patientId: patient.id,
      patientName: patient.fullName,
      patientMrn: patient.mrn,
      doctorWallet: doctor.wallet,
      doctorName: doctor.name,
      date,
      time,
      reason: text(body.reason, "Reason", { max: 200 }),
      status: "Scheduled",
      createdAt: nowIso(),
    };
    audit(store, session, "appointment_created", { appointmentId: id });
    await store.save();
    return { status: 201, body: data.appointments[id] };
  });

  // ----- Orders ---------------------------------------------------------------

  route("GET", /^\/api\/hms\/orders$/, async ({ session, url }) => {
    requireRole(session, ["hospital", "doctor", "lab", "pharmacy"]);
    const type = url.searchParams.get("type");
    return Object.values(data.orders)
      .filter((order) => order.hospitalAddress === session.hospitalAddress)
      .filter((order) => {
        if (session.role === "lab") return order.type === "lab";
        if (session.role === "pharmacy") return order.type === "pharmacy";
        if (session.role === "doctor") return order.doctorWallet === session.address;
        return true;
      })
      .filter((order) => !type || order.type === type)
      .map(publicOrder);
  });

  route("POST", /^\/api\/hms\/orders$/, async ({ session, body }) => {
    requireRole(session, ["doctor"]);
    if (!["lab", "pharmacy"].includes(body.type)) throw new HttpError(400, "Order type must be lab or pharmacy.");
    if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 20) throw new HttpError(400, "Choose between 1 and 20 items.");
    const items = body.items.map((item) => text(item, "Order item", { max: 200, required: true }));
    const patient = findHospitalPatient(session, text(body.patientId, "Patient", { max: 64, required: true }));
    if (patient.assignedDoctorWallet !== session.address) throw new HttpError(403, "This patient is not assigned to you.");
    const connection = await chain.getConnection(patient.wallet, patient.hospitalAddress, { fresh: true });
    if (!connection.active) throw new HttpError(403, "The patient's hospital connection is not active on-chain.");

    const id = `${body.type === "lab" ? "LAB" : "RX"}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const order = {
      id,
      type: body.type,
      hospitalAddress: session.hospitalAddress,
      patientId: patient.id,
      patientAddress: patient.wallet,
      patientName: patient.fullName,
      patientMrn: patient.mrn,
      doctorWallet: session.address,
      doctorName: session.name,
      items,
      status: "Sent",
      result: "",
      resultFile: null,
      createdAt: nowIso(),
    };
    data.orders[id] = order;
    if (order.type === "pharmacy") {
      createCopy(order, { title: `Prescription ${id}`, details: items.join(", ") });
    }
    audit(store, session, "order_created", { orderId: id, orderType: order.type, patientAddress: patient.wallet });
    await store.save();
    return { status: 201, body: publicOrder(order) };
  });

  route("PATCH", /^\/api\/hms\/orders\/([^/]+)$/, async ({ session, params, body }) => {
    requireRole(session, ["lab", "pharmacy"]);
    const order = data.orders[decodeURIComponent(params[0])];
    if (!order || order.hospitalAddress !== session.hospitalAddress || order.type !== session.role) throw new HttpError(404, "Order not found.");
    const statuses = order.type === "lab" ? LAB_STATUSES : PHARMACY_STATUSES;
    if ("status" in body) {
      if (!statuses.includes(body.status)) throw new HttpError(400, `Status must be one of: ${statuses.join(", ")}.`);
      order.status = body.status;
    }
    if (order.type === "lab" && "result" in body) order.result = text(body.result, "Result", { max: 2000 });
    order.updatedAt = nowIso();
    if (order.type === "lab" && order.status === "Completed") {
      createCopy(order, {
        title: `Laboratory result ${order.id}`,
        details: `${order.items.join(", ")}: ${order.result || "Completed result"}`,
      });
    }
    audit(store, session, "order_updated", { orderId: order.id, status: order.status });
    await store.save();
    return publicOrder(order);
  });

  route("POST", /^\/api\/hms\/orders\/([^/]+)\/result-file$/, async ({ session, params, request }) => {
    requireRole(session, ["lab"]);
    const order = data.orders[decodeURIComponent(params[0])];
    if (!order || order.hospitalAddress !== session.hospitalAddress || order.type !== "lab") throw new HttpError(404, "Order not found.");
    const contentType = String(request.headers["content-type"] || "application/octet-stream").split(";")[0].trim().toLowerCase();
    if (!RESULT_CONTENT_TYPES.has(contentType)) throw new HttpError(415, "Upload an image, PDF, DICOM, or binary result file.");
    if (Number(request.headers["content-length"] || 0) > MAX_RESULT_BYTES) throw new HttpError(413, "Result files must be no larger than 5 MB.");
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > MAX_RESULT_BYTES) throw new HttpError(413, "Result files must be no larger than 5 MB.");
      chunks.push(chunk);
    }
    if (!size) throw new HttpError(400, "The result file is empty.");
    let fileName = "lab-result";
    try {
      fileName = decodeURIComponent(String(request.headers["x-file-name"] || "lab-result"));
    } catch {
      fileName = "lab-result";
    }
    fileName = fileName.replace(/[^\w.-]/g, "_").slice(0, 120) || "lab-result";
    const storageName = `${order.id.replace(/[^\w-]/g, "_")}-${randomUUID()}.enc`;
    await files.write(storageName, Buffer.concat(chunks));
    if (order.resultFile?.storageName) await files.remove(order.resultFile.storageName);
    order.resultFile = { fileName, contentType, size, storageName, encrypted: true, uploadedAt: nowIso() };
    order.updatedAt = nowIso();
    const copy = Object.values(data.patientCopies).find((item) => item.sourceId === order.id);
    if (copy) copy.resultFile = order.resultFile;
    audit(store, session, "result_file_uploaded", { orderId: order.id });
    await store.save();
    return { status: 201, body: publicResultFile(order.resultFile) };
  });

  route("GET", /^\/api\/hms\/orders\/([^/]+)\/result-file$/, async ({ session, params, response }) => {
    if (!session) throw new HttpError(401, "Sign in to continue.");
    const order = data.orders[decodeURIComponent(params[0])];
    if (!order?.resultFile?.storageName || !canReadResultFile(session, order)) throw new HttpError(404, "Result file not found.");
    let bytes;
    try {
      bytes = await files.read(order.resultFile.storageName);
    } catch {
      throw new HttpError(404, "Result file not found.");
    }
    response.writeHead(200, {
      "Content-Type": order.resultFile.contentType || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${order.resultFile.fileName}"`,
      "Content-Length": bytes.length,
      "Cache-Control": "no-store",
    });
    response.end(bytes);
    return undefined;
  });

  // ----- Patient copies -------------------------------------------------------

  route("GET", /^\/api\/hms\/patient-copies$/, async ({ session }) => {
    requireRole(session, ["patient"]);
    return Object.values(data.patientCopies).filter((copy) => copy.patientAddress === session.address).map(publicCopy);
  });

  route("PATCH", /^\/api\/hms\/patient-copies\/([^/]+)$/, async ({ session, params, body }) => {
    requireRole(session, ["patient"]);
    const copy = data.patientCopies[decodeURIComponent(params[0])];
    if (!copy || copy.patientAddress !== session.address) throw new HttpError(404, "Patient copy not found.");
    if (copy.status !== "Pending patient approval") throw new HttpError(409, "This copy has already been decided.");
    if (!["approved", "rejected"].includes(body.status)) throw new HttpError(400, "Status must be approved or rejected.");
    copy.status = body.status === "approved" ? "Approved" : "Rejected";
    if (body.status === "approved" && body.cid) copy.cid = text(body.cid, "CID", { max: 120 });
    copy.updatedAt = nowIso();
    audit(store, { ...session, hospitalAddress: copy.hospitalAddress }, `patient_copy_${body.status}`, { copyId: copy.id });
    await store.save();
    return publicCopy(copy);
  });

  // ----- Hospital administration ---------------------------------------------

  route("GET", /^\/api\/hms\/export$/, async ({ session }) => {
    requireRole(session, ["hospital"]);
    const mine = (collection) => Object.values(collection).filter((item) => item.hospitalAddress === session.hospitalAddress);
    return {
      hospital: session.hospitalName,
      hospitalAddress: session.hospitalAddress,
      exportedAt: nowIso(),
      staff: mine(data.staffAccounts).map(({ username, name, role, createdAt }) => ({ username, name, role, createdAt })),
      patients: mine(data.patients),
      appointments: mine(data.appointments),
      orders: mine(data.orders).map(publicOrder),
      patientCopies: mine(data.patientCopies).map(publicCopy),
      audit: data.audit.filter((entry) => entry.hospitalAddress === session.hospitalAddress),
    };
  });

  route("POST", /^\/api\/hms\/reset$/, async ({ session, request }) => {
    requireRole(session, ["hospital"]);
    const remote = request.socket.remoteAddress || "";
    const loopback = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(remote);
    if (!config.allowDemoReset || !loopback) throw new HttpError(403, "Demo reset is disabled. Set ALLOW_DEMO_RESET=true and call it from this machine.");
    const hospital = session.hospitalAddress;
    for (const name of ["staffAccounts", "patients", "appointments", "orders", "patientCopies"]) {
      for (const [key, item] of Object.entries(data[name])) {
        if (item.hospitalAddress !== hospital) continue;
        if (name === "orders" && item.resultFile?.storageName) await files.remove(item.resultFile.storageName);
        if (name === "staffAccounts") auth.endStaffSessions(key);
        delete data[name][key];
      }
    }
    data.audit = data.audit.filter((entry) => entry.hospitalAddress !== hospital);
    await store.save();
    return { reset: true };
  });

  return routes;
}
