// Short-lived, wallet-signed sessions for handing a doctor an encrypted bundle
// of file keys. Moved unchanged from the original server.js.
import { verifyMessage } from "ethers";

const maxShareSessions = 5000;
const shareSessionLifetimeMs = 10 * 60 * 1000;

export function createShareRoutes({ sendJson, readJsonBody }) {
  const shareSessions = new Map();
  const shareRequestCounts = new Map();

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

  return async function handleShare(request, response, url) {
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
  };
}
