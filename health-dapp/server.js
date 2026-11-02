import { createServer } from "node:http";
import { stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyMessage } from "ethers";
import { PinataSDK } from "pinata";
import { randomBytes, scryptSync, timingSafeEqual, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile, readFile } from "node:fs/promises";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));
const distDirectory = resolve(projectRoot, "dist");
const resultFilesDirectory = resolve(projectRoot, ".medchain-hms-results");
const port = Number(process.env.PORT || 3000);
const maxUploadBytes = 5 * 1024 * 1024;
const allowedTypes = new Set(["application/octet-stream"]);
const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};
const uploadCounts = new Map();
const shareSessions = new Map();
const shareRequestCounts = new Map();
const maxShareSessions = 5000;
const maxShareBodyBytes = 64 * 1024;
const shareSessionLifetimeMs = 10 * 60 * 1000;

const hmsStorePath = resolve(projectRoot, ".medchain-hms-store.json");
const hmsStore = { doctorAccounts: {}, patients: {}, orders: {}, patientCopies: {}, audit: [] };
if (existsSync(hmsStorePath)) {
  try { Object.assign(hmsStore, JSON.parse(await readFile(hmsStorePath, "utf8"))); } catch {}
}
function saveHmsStore() {
  writeFile(hmsStorePath, JSON.stringify(hmsStore, null, 2)).catch(() => {});
}
function hashPassword(password, salt = randomBytes(16).toString("hex")) {
  return { salt, hash: scryptSync(password, salt, 64).toString("hex") };
}
function verifyPassword(password, stored) {
  if (!stored?.salt || !stored?.hash) return false;
  const expected = Buffer.from(stored.hash, "hex");
  const actual = scryptSync(password, stored.salt, 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const placeholderJwtValues = new Set([
  "",
  "******",
  "***",
  "changeme",
  "change-me",
  "example",
  "replace-me",
  "replace_me",
  "your-pinata-jwt",
  "your_pinata_jwt",
  "token",
]);

function hasValidPinataJwt(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length < 20) return false;
  const normalized = trimmed.toLowerCase();
  return !placeholderJwtValues.has(normalized) && !placeholderJwtValues.has(trimmed);
}

const pinataJwt = process.env.PINATA_JWT?.trim();
const pinata = hasValidPinataJwt(pinataJwt)
  ? new PinataSDK({
    pinataJwt,
    ...(process.env.PINATA_GATEWAY ? { pinataGateway: process.env.PINATA_GATEWAY } : {}),
  })
  : null;

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(payload));
}

function setSecurityHeaders(request, response) {
  const origin = request?.headers?.origin;
  if (origin && /^https?:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) {
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Access-Control-Allow-Headers", "Content-Type, X-File-Name, Authorization");
    response.setHeader("Access-Control-Expose-Headers", "Content-Disposition, Content-Length, Content-Type");
    response.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,OPTIONS");
  }
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
}

function isRateLimited(request) {
  const now = Date.now();
  for (const [address, entry] of uploadCounts) {
    if (entry.resetAt <= now) uploadCounts.delete(address);
  }

  const address = request.socket.remoteAddress || "unknown";
  const current = uploadCounts.get(address);
  if (!current || current.resetAt <= now) {
    uploadCounts.set(address, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  current.count += 1;
  return current.count > 10;
}

function isEncryptedEnvelope(fileBytes) {
  if (fileBytes.length < 12 || fileBytes.toString("ascii", 0, 4) !== "MCDF") return false;
  const headerLength = fileBytes.readUInt32BE(4);
  const headerEnd = 8 + headerLength;
  if (headerLength === 0 || headerEnd >= fileBytes.length) return false;
  try {
    const header = JSON.parse(fileBytes.toString("utf8", 8, headerEnd));
    const validFileIv = typeof header.iv === "string" && Buffer.from(header.iv, "base64").length === 12;
    if (header.version === 1) return validFileIv;
    return header.version === 2
      && validFileIv
      && typeof header.keySalt === "string"
      && Buffer.from(header.keySalt, "base64").length === 16
      && typeof header.keyIv === "string"
      && Buffer.from(header.keyIv, "base64").length === 12
      && typeof header.wrappedKey === "string"
      && Buffer.from(header.wrappedKey, "base64").length === 48;
  } catch {
    return false;
  }
}

function getPinataErrorDetail(error) {
  if (typeof error?.details?.error !== "string") return "";
  return error.details.error
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[redacted token]")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, 300);
}

function isShareSessionId(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function verifyWalletSignature(wallet, message, signature) {
  try {
    return typeof wallet === "string"
      && verifyMessage(message, signature).toLowerCase() === wallet.toLowerCase();
  } catch {
    return false;
  }
}

async function readJsonBody(request) {
  const chunks = [];
  let bytesRead = 0;
  for await (const chunk of request) {
    bytesRead += chunk.length;
    if (bytesRead > maxShareBodyBytes) throw new Error("Request body is too large.");
    chunks.push(chunk);
  }
  try {
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("Request body must be a JSON object.");
    }
    return payload;
  } catch {
    throw new Error("Request body must be valid JSON.");
  }
}

function cleanShareSessions() {
  const now = Date.now();
  for (const [id, session] of shareSessions) {
    if (session.expiresAt <= now) shareSessions.delete(id);
  }
}

function isShareRateLimited(request) {
  const now = Date.now();
  for (const [address, entry] of shareRequestCounts) {
    if (entry.resetAt <= now) shareRequestCounts.delete(address);
  }
  const address = request.socket.remoteAddress || "unknown";
  const current = shareRequestCounts.get(address);
  if (!current || current.resetAt <= now) {
    shareRequestCounts.set(address, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  current.count += 1;
  return current.count > 120;
}

async function createShareSession(request, response) {
    if (request.method !== "POST") {
      response.setHeader("Allow", "POST");
      sendJson(response, 405, { error: "Use POST to create a share session." });
      return;
    }
    cleanShareSessions();
    if (shareSessions.size >= maxShareSessions) {
      sendJson(response, 503, { error: "Share sessions are busy. Try again shortly." });
      return;
    }
    let body;
    try {
      body = await readJsonBody(request);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return;
    }
    const { sessionId, patientAddress, expiresAt, signature } = body;
    const expiresAtMs = Number(expiresAt) * 1000;
    if (
      !isShareSessionId(sessionId)
      || !/^0x[a-fA-F0-9]{40}$/.test(patientAddress || "")
      || !Number.isInteger(expiresAt)
      || expiresAtMs <= Date.now()
      || expiresAtMs > Date.now() + shareSessionLifetimeMs + 5000
    ) {
      sendJson(response, 400, { error: "Share session details are invalid or expired." });
      return;
    }
    const message = `MEDCHAIN_SHARE_CREATE_V1\n${sessionId}\n${patientAddress.toLowerCase()}\n${expiresAt}`;
    if (!verifyWalletSignature(patientAddress, message, signature)) {
      sendJson(response, 401, { error: "Patient wallet signature could not be verified." });
      return;
    }
    if (shareSessions.has(sessionId)) {
      sendJson(response, 409, { error: "This share session already exists." });
      return;
    }
    shareSessions.set(sessionId, {
      patientAddress,
      expiresAt: expiresAtMs,
      doctorAddress: "",
      doctorPublicKey: "",
      doctorSignature: "",
      patientPublicKey: "",
      payload: null,
    });
    sendJson(response, 201, { sessionId, expiresAt });
  }

async function joinShareSession(request, response, sessionId) {
    if (request.method !== "POST") {
      response.setHeader("Allow", "POST");
      sendJson(response, 405, { error: "Use POST to join a share session." });
      return;
    }
    cleanShareSessions();
    const session = shareSessions.get(sessionId);
    if (!session) {
      sendJson(response, 404, { error: "Share session not found or expired." });
      return;
    }
    let body;
    try {
      body = await readJsonBody(request);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return;
    }
    const { doctorAddress, publicKey, signature } = body;
    let decodedPublicKey;
    try {
      decodedPublicKey = Buffer.from(publicKey, "base64");
    } catch {
      decodedPublicKey = Buffer.alloc(0);
    }
    if (
      !/^0x[a-fA-F0-9]{40}$/.test(doctorAddress || "")
      || decodedPublicKey.length !== 65
      || decodedPublicKey[0] !== 4
      || session.doctorAddress
    ) {
      sendJson(response, 400, { error: "Doctor session details are invalid or this session is already joined." });
      return;
    }
    const message = `MEDCHAIN_SHARE_JOIN_V1\n${sessionId}\n${session.patientAddress.toLowerCase()}\n${doctorAddress.toLowerCase()}\n${publicKey}\n${Math.floor(session.expiresAt / 1000)}`;
    if (!verifyWalletSignature(doctorAddress, message, signature)) {
      sendJson(response, 401, { error: "Doctor wallet signature could not be verified." });
      return;
    }
    session.doctorAddress = doctorAddress;
    session.doctorPublicKey = publicKey;
    session.doctorSignature = signature;
    sendJson(response, 200, { status: "joined" });
  }

async function deliverSharePayload(request, response, sessionId) {
    if (request.method !== "POST") {
      response.setHeader("Allow", "POST");
      sendJson(response, 405, { error: "Use POST to send a share payload." });
      return;
    }
    cleanShareSessions();
    const session = shareSessions.get(sessionId);
    if (!session) {
      sendJson(response, 404, { error: "Share session not found or expired." });
      return;
    }
    if (!session.doctorAddress) {
      sendJson(response, 409, { error: "The doctor must join before the patient can approve sharing." });
      return;
    }
    if (session.payload) {
      sendJson(response, 409, { error: "This session has already received a sharing payload." });
      return;
    }
    let body;
    try {
      body = await readJsonBody(request);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return;
    }
    const { patientAddress, publicKey, iv, ciphertext, signature } = body;
    let decodedPublicKey;
    let decodedIv;
    let decodedCiphertext;
    try {
      decodedPublicKey = Buffer.from(publicKey, "base64");
      decodedIv = Buffer.from(iv, "base64");
      decodedCiphertext = Buffer.from(ciphertext, "base64");
    } catch {
      decodedPublicKey = Buffer.alloc(0);
      decodedIv = Buffer.alloc(0);
      decodedCiphertext = Buffer.alloc(0);
    }
    if (
      typeof patientAddress !== "string"
      || patientAddress.toLowerCase() !== session.patientAddress.toLowerCase()
      || decodedPublicKey.length !== 65
      || decodedPublicKey[0] !== 4
      || decodedIv.length !== 12
      || decodedCiphertext.length < 17
    ) {
      sendJson(response, 400, { error: "Encrypted sharing payload is invalid." });
      return;
    }
    const expiresAt = Math.floor(session.expiresAt / 1000);
    const message = `MEDCHAIN_SHARE_PAYLOAD_V1\n${sessionId}\n${patientAddress.toLowerCase()}\n${publicKey}\n${iv}\n${ciphertext}\n${expiresAt}`;
    if (!verifyWalletSignature(patientAddress, message, signature)) {
      sendJson(response, 401, { error: "Patient approval signature could not be verified." });
      return;
    }
    session.patientPublicKey = publicKey;
    session.payload = { patientAddress, publicKey, iv, ciphertext, signature };
    sendJson(response, 201, { status: "sent" });
  }

function getShareSession(response, sessionId) {
    cleanShareSessions();
    const session = shareSessions.get(sessionId);
    if (!session) {
      sendJson(response, 404, { error: "Share session not found or expired." });
      return;
    }
    sendJson(response, 200, {
      patientAddress: session.patientAddress,
      expiresAt: Math.floor(session.expiresAt / 1000),
      doctorAddress: session.doctorAddress || null,
      doctorPublicKey: session.doctorPublicKey || null,
      doctorSignature: session.doctorSignature || null,
      patientPublicKey: session.patientPublicKey || null,
      payload: session.payload,
    });
  }

async function upload(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    sendJson(response, 405, { error: "Use POST to upload a sample file." });
    return;
  }

  if (process.env.UPLOADS_ENABLED !== "true") {
    sendJson(response, 503, { error: "Uploads are disabled. Enable them in the server environment to continue." });
    return;
  }
  if (!pinata) {
    sendJson(response, 503, {
      error: "Uploads are not configured. Set a valid PINATA_JWT in the server environment before enabling uploads.",
    });
    return;
  }
  if (isRateLimited(request)) {
    sendJson(response, 429, { error: "Upload limit reached. Please wait a minute and try again." });
    return;
  }

  const contentType = String(request.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (!allowedTypes.has(contentType)) {
    sendJson(response, 415, { error: "Only encrypted MedChain file envelopes are accepted." });
    return;
  }
  const contentLength = Number(request.headers["content-length"] || 0);
  if (contentLength > maxUploadBytes) {
    sendJson(response, 413, { error: "Sample files must be no larger than 5 MB." });
    return;
  }

  const chunks = [];
  let bytesRead = 0;
  for await (const chunk of request) {
    bytesRead += chunk.length;
    if (bytesRead > maxUploadBytes) {
      sendJson(response, 413, { error: "Sample files must be no larger than 5 MB." });
      return;
    }
    chunks.push(chunk);
  }
  if (bytesRead === 0) {
    sendJson(response, 400, { error: "The uploaded file is empty." });
    return;
  }

  const fileBytes = Buffer.concat(chunks);
  if (!isEncryptedEnvelope(fileBytes)) {
    sendJson(response, 400, { error: "Uploads must be encrypted MedChain file envelopes." });
    return;
  }

  let fileName = "sample-upload";
  try {
    const encodedName = String(request.headers["x-file-name"] || "");
    if (encodedName) fileName = decodeURIComponent(encodedName).replace(/[^\w.-]/g, "_").slice(0, 100);
  } catch {
    sendJson(response, 400, { error: "The file name is invalid." });
    return;
  }

  try {
    const file = new File([fileBytes], fileName || "encrypted-sample.medchain", { type: contentType });
    const result = await pinata.upload.public.file(file);
    sendJson(response, 201, { cid: result.cid });
  } catch (error) {
    const statusCode = Number(error?.statusCode);
    const providerDetail = getPinataErrorDetail(error);
    console.error("Pinata upload failed:", {
      name: error?.name || "Error",
      statusCode: Number.isInteger(statusCode) ? statusCode : undefined,
    });

    if (statusCode === 401 || statusCode === 403) {
      const invalidSignature = /signature is invalid/i.test(providerDetail);
      sendJson(response, 502, {
        error: invalidSignature
          ? "Pinata rejected the JWT because its signature is invalid. Generate a fresh JWT in Pinata, replace PINATA_JWT in .env without quotes, and fully restart the API server."
          : `Pinata rejected this upload (HTTP ${statusCode}).${providerDetail ? ` Provider response: ${providerDetail}` : " Verify the active JWT and its upload permissions."}`,
      });
      return;
    }

    sendJson(response, 502, {
      error: Number.isInteger(statusCode)
        ? `Pinata upload failed (HTTP ${statusCode}). Check the server logs and Pinata account.`
        : "The storage provider could not accept the sample upload. Check the server logs and retry.",
    });
  }
}

async function serveStatic(request, response, pathname) {
  const normalizedPath = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
  let filePath = resolve(distDirectory, `.${normalizedPath === sep ? "/" : normalizedPath}`);
  if (!filePath.startsWith(`${distDirectory}${sep}`) && filePath !== distDirectory) {
    sendJson(response, 400, { error: "Invalid request path." });
    return;
  }

  try {
    const fileStats = await stat(filePath);
    if (fileStats.isDirectory()) filePath = join(filePath, "index.html");
    const contents = await readFile(filePath);
    response.writeHead(200, {
      "Cache-Control": filePath.endsWith("index.html") ? "no-cache" : "public, max-age=3600",
      "Content-Type": contentTypes[extname(filePath)] || "application/octet-stream",
    });
    response.end(contents);
  } catch {
    const indexPath = join(distDirectory, "index.html");
    try {
      const index = await readFile(indexPath);
      response.writeHead(200, { "Cache-Control": "no-cache", "Content-Type": contentTypes[".html"] });
      response.end(index);
    } catch {
      sendJson(response, 503, { error: "The production build is missing. Run npm run build first." });
    }
  }
}

const server = createServer(async (request, response) => {
  setSecurityHeaders(request, response);
  if (request.method === "OPTIONS") {
    sendJson(response, 204, {});
    return;
  }
  let url;
  try {
    url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
  } catch {
    sendJson(response, 400, { error: "Invalid request URL." });
    return;
  }

  if (url.pathname === "/api/health") {
    sendJson(response, 200, { status: "ok", uploadsEnabled: process.env.UPLOADS_ENABLED === "true" && Boolean(pinata) });
    return;
  }
  if (url.pathname === "/api/upload") {
    await upload(request, response);
    return;
  }
  const resultFileMatch = url.pathname.match(/^\/api\/hms\/orders\/([^/]+)\/result-file$/);
  if (resultFileMatch) {
    const orderId = decodeURIComponent(resultFileMatch[1]);
    if (request.method === "POST") {
      const contentType = String(request.headers["content-type"] || "application/octet-stream").split(";")[0].trim().toLowerCase();
      const allowedResultTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf", "application/dicom", "application/octet-stream"]);
      if (!allowedResultTypes.has(contentType)) { sendJson(response, 415, { error: "Upload an image, PDF, DICOM, or binary result file." }); return; }
      const chunks = [];
      let bytesRead = 0;
      for await (const chunk of request) {
        bytesRead += chunk.length;
        if (bytesRead > maxUploadBytes) { sendJson(response, 413, { error: "Result files must be no larger than 5 MB." }); return; }
        chunks.push(chunk);
      }
      if (!bytesRead) { sendJson(response, 400, { error: "The result file is empty." }); return; }
      const fileName = String(request.headers["x-file-name"] || "lab-result").replace(/[^\w.-]/g, "_").slice(0, 120);
      const storageName = `${orderId.replace(/[^\w.-]/g, "_")}-${randomUUID()}-${fileName}`;
      await mkdir(resultFilesDirectory, { recursive: true });
      await writeFile(join(resultFilesDirectory, storageName), Buffer.concat(chunks));
      const resultFile = { fileName, contentType, size: bytesRead, storageName, url: `/api/hms/orders/${encodeURIComponent(orderId)}/result-file` };
      const order = hmsStore.orders[orderId];
      if (order) { Object.assign(order, { resultFile, updatedAt: new Date().toISOString() }); saveHmsStore(); }
      sendJson(response, 201, resultFile);
      return;
    }
    if (request.method === "GET") {
      const order = hmsStore.orders[orderId];
      const resultFile = order?.resultFile;
      if (!resultFile?.storageName) { sendJson(response, 404, { error: "Result file not found." }); return; }
      try {
        const filePath = join(resultFilesDirectory, resultFile.storageName);
        if (!existsSync(filePath) || normalize(filePath).startsWith(`${normalize(resultFilesDirectory)}${sep}`) === false) { sendJson(response, 404, { error: "Result file not found." }); return; }
        const bytes = await readFile(filePath);
        response.writeHead(200, { "Content-Type": resultFile.contentType || "application/octet-stream", "Content-Disposition": `inline; filename="${resultFile.fileName}"`, "Cache-Control": "private, max-age=300", "Content-Length": bytes.length });
        response.end(bytes);
      } catch (error) { sendJson(response, 404, { error: "Result file not found." }); }
      return;
    }
  }

  if (url.pathname.startsWith("/api/hms/")) {
    try {
      if (url.pathname === "/api/hms/doctor-accounts" && request.method === "POST") {
        const body = await readJsonBody(request);
        const { username, password, name, wallet, specialty, hospital } = body;
        if (!username || !password || password.length < 8 || !/^0x[a-fA-F0-9]{40}$/.test(wallet || "") || !name) {
          sendJson(response, 400, { error: "Doctor username, password, name, and wallet are required." }); return;
        }
        hmsStore.doctorAccounts[username.toLowerCase()] = { username, name, wallet: wallet.toLowerCase(), specialty, hospital, ...hashPassword(password) };
        saveHmsStore(); sendJson(response, 201, { username, name, wallet, specialty }); return;
      }
      if (url.pathname === "/api/hms/doctor-login" && request.method === "POST") {
        const { username, password } = await readJsonBody(request);
        const account = hmsStore.doctorAccounts[username?.toLowerCase()];
        if (!account || !verifyPassword(password || "", account)) { sendJson(response, 401, { error: "Invalid doctor credentials." }); return; }
        sendJson(response, 200, { username: account.username, name: account.name, wallet: account.wallet, specialty: account.specialty, hospital: account.hospital }); return;
      }
      if (url.pathname === "/api/hms/reset" && request.method === "POST") {
        Object.assign(hmsStore, { doctorAccounts: {}, patients: {}, orders: {}, patientCopies: {}, audit: [] });
        saveHmsStore();
        sendJson(response, 200, { reset: true }); return;
      }
      if (url.pathname === "/api/hms/patients" && request.method === "POST") {
        const patient = await readJsonBody(request);
        if (!patient.fullName || !/^0x[a-fA-F0-9]{40}$/.test(patient.wallet || "") || !patient.hospitalAddress) {
          sendJson(response, 400, { error: "Patient name, wallet, and hospital address are required." }); return;
        }
        const id = patient.mrn || `MRN-${randomUUID().slice(0, 8).toUpperCase()}`;
        const record = { ...patient, mrn: id, approved: false, createdAt: new Date().toISOString() };
        hmsStore.patients[id] = record;
        hmsStore.audit.push({ type: "patient_registered", patientMrn: id, patientAddress: patient.wallet, hospitalAddress: patient.hospitalAddress, timestamp: new Date().toISOString() });
        saveHmsStore(); sendJson(response, 201, record); return;
      }
      if (url.pathname === "/api/hms/patients" && request.method === "GET") {
        const hospital = url.searchParams.get("hospitalAddress")?.toLowerCase();
        const doctor = url.searchParams.get("doctorWallet")?.toLowerCase();
        const now = Date.now();
        const values = Object.values(hmsStore.patients)
          .map((patient) => {
            if (patient.connectionExpiresAt && new Date(patient.connectionExpiresAt).getTime() <= now && patient.approved) {
              patient.approved = false;
              patient.updatedAt = new Date().toISOString();
              patient.connectionExpired = true;
            }
            return patient;
          })
          .filter((patient) =>
            (!hospital || patient.hospitalAddress?.toLowerCase() === hospital)
            && (!doctor || patient.assignedDoctorWallet?.toLowerCase() === doctor || patient.doctorWallet?.toLowerCase() === doctor));
        saveHmsStore();
        sendJson(response, 200, values); return;
      }
      if (url.pathname === "/api/hms/patients/status" && request.method === "PATCH") {
        const body = await readJsonBody(request);
        const patientAddress = body.patientAddress?.toLowerCase();
        const hospitalAddress = body.hospitalAddress?.toLowerCase();
        const patient = Object.values(hmsStore.patients).find((item) =>
          item.wallet?.toLowerCase() === patientAddress
          && (!hospitalAddress || item.hospitalAddress?.toLowerCase() === hospitalAddress));
        if (!patient) { sendJson(response, 404, { error: "Patient registration not found." }); return; }
        patient.approved = Boolean(body.approved);
        patient.updatedAt = new Date().toISOString();
        patient.connectionExpiresAt = body.approved || body.connectionRequested
          ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
          : null;
        hmsStore.audit.push({ type: patient.approved ? "patient_connection_approved" : "patient_connection_revoked", patientMrn: patient.mrn, patientAddress: patient.wallet, hospitalAddress: patient.hospitalAddress, timestamp: patient.updatedAt });
        saveHmsStore(); sendJson(response, 200, patient); return;
      }
      const patientMatch = url.pathname.match(/^\/api\/hms\/patients\/([^/]+)$/);
      if (patientMatch && request.method === "PATCH") {
        const mrn = decodeURIComponent(patientMatch[1]);
        const patient = hmsStore.patients[mrn];
        if (!patient) { sendJson(response, 404, { error: "Patient not found." }); return; }
        const body = await readJsonBody(request);
        Object.assign(patient, body, { updatedAt: new Date().toISOString() });
        saveHmsStore(); sendJson(response, 200, patient); return;
      }
      if (url.pathname === "/api/hms/orders" && request.method === "POST") {
        const order = await readJsonBody(request);
        if (!order.patientAddress || !order.type || !order.items?.length) { sendJson(response, 400, { error: "Patient, order type, and items are required." }); return; }
        const id = `${order.type === "lab" ? "LAB" : "RX"}-${randomUUID().slice(0, 8).toUpperCase()}`;
        const record = { id, ...order, status: "Sent", result: "", createdAt: new Date().toISOString(), approved: false };
        hmsStore.orders[id] = record;
        hmsStore.audit.push({ type: "order_created", orderId: id, orderType: order.type, patientAddress: order.patientAddress, timestamp: record.createdAt });
        saveHmsStore(); sendJson(response, 201, record); return;
      }
      if (url.pathname === "/api/hms/orders" && request.method === "GET") {
        const patientAddress = url.searchParams.get("patientAddress")?.toLowerCase();
        const type = url.searchParams.get("type")?.toLowerCase();
        const values = Object.values(hmsStore.orders).filter((order) =>
          (!patientAddress || order.patientAddress?.toLowerCase() === patientAddress)
          && (!type || order.type?.toLowerCase() === type));
        sendJson(response, 200, values); return;
      }
      const orderMatch = url.pathname.match(/^\/api\/hms\/orders\/([^/]+)$/);
      if (orderMatch && request.method === "PATCH") {
        const body = await readJsonBody(request);
        const order = hmsStore.orders[orderMatch[1]];
        if (!order) { sendJson(response, 404, { error: "Order not found." }); return; }
        Object.assign(order, body, { updatedAt: new Date().toISOString() });
        hmsStore.audit.push({ type: "order_updated", orderId: order.id, status: order.status, timestamp: order.updatedAt });
        if (order.type === "lab" && order.status === "Completed") {
          const existing = Object.values(hmsStore.patientCopies).find((copy) => copy.source === "lab" && copy.sourceId === order.id);
          if (!existing) {
            const copyId = randomUUID();
            hmsStore.patientCopies[copyId] = {
              id: copyId,
              patientAddress: order.patientAddress,
              title: `Laboratory result ${order.id}`,
              details: `${order.items?.join(", ") || "Laboratory tests"}: ${order.result || "Completed result"}`,
              source: "lab",
              sourceId: order.id,
              resultFile: order.resultFile ? { ...order.resultFile, url: order.resultFile.url } : null,
              doctorWallet: order.doctorWallet,
              doctorName: order.doctorName,
              status: "Pending patient approval",
              createdAt: new Date().toISOString()
            };
          }
        }
        saveHmsStore(); sendJson(response, 200, order); return;
      }
      if (url.pathname === "/api/hms/patient-copies" && request.method === "POST") {
        const copy = await readJsonBody(request);
        if (!copy.patientAddress || !copy.title) { sendJson(response, 400, { error: "Patient address and copy title are required." }); return; }
        const id = randomUUID();
        const record = { id, ...copy, status: "Pending patient approval", createdAt: new Date().toISOString() };
        hmsStore.patientCopies[id] = record;
        saveHmsStore(); sendJson(response, 201, record); return;
      }
      if (url.pathname === "/api/hms/patient-copies" && request.method === "GET") {
        const patientAddress = url.searchParams.get("patientAddress")?.toLowerCase();
        const values = Object.values(hmsStore.patientCopies).filter((copy) => !patientAddress || copy.patientAddress?.toLowerCase() === patientAddress);
        sendJson(response, 200, values); return;
      }
      const copyMatch = url.pathname.match(/^\/api\/hms\/patient-copies\/([^/]+)$/);
      if (copyMatch && request.method === "PATCH") {
        const copy = hmsStore.patientCopies[copyMatch[1]];
        if (!copy) { sendJson(response, 404, { error: "Patient copy not found." }); return; }
        const body = await readJsonBody(request);
        Object.assign(copy, { status: body.status === "approved" ? "Approved" : "Rejected", updatedAt: new Date().toISOString() });
        if (body.status === "approved") hmsStore.audit.push({ type: "patient_copy_approved", copyId: copy.id, timestamp: copy.updatedAt });
        saveHmsStore(); sendJson(response, 200, copy); return;
      }
      sendJson(response, 404, { error: "HMS API route not found." });
    } catch (error) {
      sendJson(response, 400, { error: error.message });
    }
    return;
  }
  if (url.pathname.startsWith("/api/share/")) {
    if (isShareRateLimited(request)) {
      sendJson(response, 429, { error: "Share-session request limit reached. Try again shortly." });
      return;
    }
    if (url.pathname === "/api/share/sessions") {
      await createShareSession(request, response);
      return;
    }
    const joinMatch = url.pathname.match(/^\/api\/share\/sessions\/([a-f0-9]{64})\/join$/);
    if (joinMatch) {
      await joinShareSession(request, response, joinMatch[1]);
      return;
    }
    const payloadMatch = url.pathname.match(/^\/api\/share\/sessions\/([a-f0-9]{64})\/payload$/);
    if (payloadMatch) {
      await deliverSharePayload(request, response, payloadMatch[1]);
      return;
    }
    const sessionMatch = url.pathname.match(/^\/api\/share\/sessions\/([a-f0-9]{64})$/);
    if (sessionMatch && request.method === "GET") {
      getShareSession(response, sessionMatch[1]);
      return;
    }
    sendJson(response, 404, { error: "Share session route not found." });
    return;
  }
  if (url.pathname.startsWith("/api/")) {
    sendJson(response, 404, { error: "API route not found." });
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" });
    response.end();
    return;
  }

  try {
    await serveStatic(request, response, url.pathname);
  } catch {
    sendJson(response, 400, { error: "Invalid request path." });
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`MedChain demo server listening on port ${port}`);
});
