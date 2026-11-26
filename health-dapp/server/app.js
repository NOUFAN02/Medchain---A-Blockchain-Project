import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { HttpError, createAuth } from "./auth.js";
import { createHmsRoutes } from "./hms.js";
import { createShareRoutes } from "./share.js";

const MAX_JSON_BYTES = 64 * 1024;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const CONTENT_TYPES = {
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

export function sendJson(response, status, payload) {
  if (response.headersSent) return;
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
  });
  response.end(status === 204 ? undefined : JSON.stringify(payload));
}

export async function readJsonBody(request) {
  const chunks = [];
  let bytesRead = 0;
  for await (const chunk of request) {
    bytesRead += chunk.length;
    if (bytesRead > MAX_JSON_BYTES) throw new HttpError(413, "Request body is too large.");
    chunks.push(chunk);
  }
  if (bytesRead === 0) return {};
  let payload;
  try {
    payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new HttpError(400, "Request body must be a JSON object.");
  return payload;
}

function setSecurityHeaders(response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  response.setHeader("X-Frame-Options", "SAMEORIGIN");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
}

function createRateLimiter(limit, windowMs = 60_000) {
  const counts = new Map();
  return (request) => {
    const now = Date.now();
    for (const [key, entry] of counts) {
      if (entry.resetAt <= now) counts.delete(key);
    }
    const key = request.socket.remoteAddress || "unknown";
    const current = counts.get(key);
    if (!current) {
      counts.set(key, { count: 1, resetAt: now + windowMs });
      return false;
    }
    current.count += 1;
    return current.count > limit;
  };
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

/**
 * Builds the MedChain HTTP server. Dependencies are injected so tests can run
 * against an in-memory store and a fake chain.
 */
export function createApp({ store, chain, files, pinata = null, config }) {
  const auth = createAuth({ store, chain });
  const hmsRoutes = createHmsRoutes({ store, chain, auth, files, config });
  const handleShare = createShareRoutes({ sendJson, readJsonBody });
  const loginLimited = createRateLimiter(config.loginRateLimit ?? 60);
  const uploadLimited = createRateLimiter(10);
  const distDirectory = config.distDirectory ? resolve(config.distDirectory) : null;

  async function requireSession(request) {
    const session = auth.getSession(request);
    if (!session) throw new HttpError(401, "Sign in to continue.");
    if (!(await auth.revalidate(session))) {
      auth.logout(session);
      throw new HttpError(401, "Your access has changed. Sign in again.");
    }
    return session;
  }

  async function handleAuth(request, response, url) {
    if (request.method !== "POST" && url.pathname !== "/api/auth/me") throw new HttpError(405, "Use POST.");
    if (["/api/auth/challenge", "/api/auth/wallet", "/api/auth/staff"].includes(url.pathname) && loginLimited(request)) {
      throw new HttpError(429, "Too many sign-in attempts. Wait a minute and try again.");
    }
    switch (url.pathname) {
      case "/api/auth/challenge": {
        const body = await readJsonBody(request);
        return sendJson(response, 200, auth.createChallenge(body.address));
      }
      case "/api/auth/wallet":
        return sendJson(response, 200, await auth.walletLogin(await readJsonBody(request)));
      case "/api/auth/staff":
        return sendJson(response, 200, await auth.staffLogin(await readJsonBody(request)));
      case "/api/auth/me": {
        const session = await requireSession(request);
        return sendJson(response, 200, auth.publicSession(session));
      }
      case "/api/auth/role": {
        const session = await requireSession(request);
        const body = await readJsonBody(request);
        return sendJson(response, 200, auth.selectRole(session, body.role));
      }
      case "/api/auth/refresh": {
        const session = await requireSession(request);
        return sendJson(response, 200, await auth.refresh(session));
      }
      case "/api/auth/logout": {
        const session = auth.getSession(request);
        if (session) auth.logout(session);
        return sendJson(response, 200, { loggedOut: true });
      }
      default:
        throw new HttpError(404, "Auth route not found.");
    }
  }

  async function handleHms(request, response, url) {
    const route = hmsRoutes.find((item) => item.method === request.method && item.pattern.test(url.pathname));
    if (!route) throw new HttpError(404, "HMS API route not found.");
    const session = await requireSession(request);
    const params = url.pathname.match(route.pattern).slice(1);
    const needsBody = ["POST", "PATCH"].includes(request.method) && !url.pathname.endsWith("/result-file");
    const body = needsBody ? await readJsonBody(request) : {};
    const result = await route.handler({ session, params, body, url, request, response });
    if (result === undefined) return;
    if (result && typeof result === "object" && "status" in result && "body" in result) {
      sendJson(response, result.status, result.body);
    } else {
      sendJson(response, 200, result);
    }
  }

  async function upload(request, response) {
    if (request.method !== "POST") throw new HttpError(405, "Use POST to upload a file.");
    const session = await requireSession(request);
    if (session.kind !== "wallet") throw new HttpError(403, "Only wallet accounts can upload encrypted records.");
    if (!config.uploadsEnabled) throw new HttpError(503, "Uploads are disabled. Enable them in the server environment to continue.");
    if (!pinata) throw new HttpError(503, "Uploads are not configured. Set a valid PINATA_JWT in the server environment before enabling uploads.");
    if (uploadLimited(request)) throw new HttpError(429, "Upload limit reached. Please wait a minute and try again.");
    const contentType = String(request.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
    if (contentType !== "application/octet-stream") throw new HttpError(415, "Only encrypted MedChain file envelopes are accepted.");
    if (Number(request.headers["content-length"] || 0) > MAX_UPLOAD_BYTES) throw new HttpError(413, "Files must be no larger than 5 MB.");

    const chunks = [];
    let bytesRead = 0;
    for await (const chunk of request) {
      bytesRead += chunk.length;
      if (bytesRead > MAX_UPLOAD_BYTES) throw new HttpError(413, "Files must be no larger than 5 MB.");
      chunks.push(chunk);
    }
    if (bytesRead === 0) throw new HttpError(400, "The uploaded file is empty.");
    const fileBytes = Buffer.concat(chunks);
    if (!isEncryptedEnvelope(fileBytes)) throw new HttpError(400, "Uploads must be encrypted MedChain file envelopes.");

    let fileName = "encrypted-record.medchain";
    try {
      const encodedName = String(request.headers["x-file-name"] || "");
      if (encodedName) fileName = decodeURIComponent(encodedName).replace(/[^\w.-]/g, "_").slice(0, 100) || fileName;
    } catch {
      throw new HttpError(400, "The file name is invalid.");
    }

    try {
      const result = await pinata.upload.public.file(new File([fileBytes], fileName, { type: contentType }));
      sendJson(response, 201, { cid: result.cid });
    } catch (error) {
      const statusCode = Number(error?.statusCode);
      const providerDetail = getPinataErrorDetail(error);
      console.error("Pinata upload failed:", { name: error?.name || "Error", statusCode: Number.isInteger(statusCode) ? statusCode : undefined });
      if (statusCode === 401 || statusCode === 403) {
        throw new HttpError(502, /signature is invalid/i.test(providerDetail)
          ? "Pinata rejected the JWT because its signature is invalid. Generate a fresh JWT in Pinata, replace PINATA_JWT in .env without quotes, and restart the API server."
          : `Pinata rejected this upload (HTTP ${statusCode}).${providerDetail ? ` Provider response: ${providerDetail}` : " Verify the active JWT and its upload permissions."}`);
      }
      throw new HttpError(502, Number.isInteger(statusCode)
        ? `Pinata upload failed (HTTP ${statusCode}). Check the server logs and Pinata account.`
        : "The storage provider could not accept the upload. Check the server logs and retry.");
    }
  }

  async function serveStatic(request, response, pathname) {
    if (!distDirectory) throw new HttpError(404, "Not found.");
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" });
      response.end();
      return;
    }
    const normalizedPath = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
    let filePath = resolve(distDirectory, `.${normalizedPath === sep ? "/" : normalizedPath}`);
    if (!filePath.startsWith(`${distDirectory}${sep}`) && filePath !== distDirectory) throw new HttpError(400, "Invalid request path.");
    try {
      const fileStats = await stat(filePath);
      if (fileStats.isDirectory()) filePath = join(filePath, "index.html");
      const contents = await readFile(filePath);
      response.writeHead(200, {
        "Cache-Control": filePath.endsWith("index.html") ? "no-cache" : "public, max-age=3600",
        "Content-Type": CONTENT_TYPES[extname(filePath)] || "application/octet-stream",
      });
      response.end(contents);
    } catch {
      // Single-page app: every unknown path (e.g. /patient, /hospital) renders index.html.
      try {
        const index = await readFile(join(distDirectory, "index.html"));
        response.writeHead(200, { "Cache-Control": "no-cache", "Content-Type": CONTENT_TYPES[".html"] });
        response.end(index);
      } catch {
        throw new HttpError(503, "The production build is missing. Run npm run build first.");
      }
    }
  }

  const server = createServer(async (request, response) => {
    setSecurityHeaders(response);
    try {
      let url;
      try {
        url = new URL(request.url || "/", "http://localhost");
      } catch {
        throw new HttpError(400, "Invalid request URL.");
      }
      if (url.pathname === "/api/health") {
        return sendJson(response, 200, {
          status: "ok",
          uploadsEnabled: Boolean(config.uploadsEnabled && pinata),
          contractConfigured: Boolean(config.contractAddress),
        });
      }
      if (url.pathname.startsWith("/api/auth/")) return await handleAuth(request, response, url);
      if (url.pathname === "/api/upload") return await upload(request, response);
      if (url.pathname.startsWith("/api/hms/")) return await handleHms(request, response, url);
      if (url.pathname.startsWith("/api/share/")) return await handleShare(request, response, url);
      if (url.pathname.startsWith("/api/")) throw new HttpError(404, "API route not found.");
      return await serveStatic(request, response, url.pathname);
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : 500;
      if (status === 500) console.error("Unhandled API error:", error);
      sendJson(response, status, { error: status === 500 ? "Internal server error." : error.message });
      // Stop reading an oversized or rejected upload body.
      if (!request.complete) request.resume();
    }
  });

  return { server, auth };
}
