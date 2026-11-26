// Session token handling and an authenticated fetch wrapper shared by every portal.
const TOKEN_KEY = "medchain_session_token";

export const ROLE_PATHS = {
  patient: "/patient",
  doctor: "/doctor",
  hospital: "/hospital",
  admission: "/admission",
  lab: "/lab",
  pharmacy: "/pharmacy",
  owner: "/owner",
  "hospital-pending": "/hospital/register",
};

export const ROLE_LABELS = {
  patient: "Patient portal",
  doctor: "Doctor workspace",
  hospital: "Hospital administration",
  admission: "Admission desk",
  lab: "Laboratory",
  pharmacy: "Pharmacy",
  owner: "Platform owner",
  "hospital-pending": "Hospital registration",
};

export function pathForRole(role) {
  return ROLE_PATHS[role] || "/login";
}

export function getToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function setToken(token) {
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Storage can be unavailable in locked-down browsers; the session then lasts for this page only.
  }
}

export function clearToken() {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignore unavailable storage.
  }
}

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * fetch() against the MedChain API with the session token attached. JSON bodies
 * are serialized automatically; pass `raw: true` to get the Response back.
 */
export async function api(path, { method = "GET", body, headers = {}, raw = false } = {}) {
  const token = getToken();
  const isJson = body !== undefined && !(body instanceof Blob) && !(body instanceof ArrayBuffer);
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(isJson ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: isJson ? JSON.stringify(body) : body,
    });
  } catch {
    throw new ApiError(0, "The MedChain API is unreachable. Start it with `npm run dev:server`.");
  }
  if (response.status === 401 && token && !path.startsWith("/api/auth/")) {
    // The session expired or access changed: send the user back to sign-in.
    clearToken();
    window.location.replace("/login?expired=1");
    throw new ApiError(401, "Your session has ended. Sign in again.");
  }
  if (raw) {
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new ApiError(response.status, payload.error || `Request failed (${response.status}).`);
    }
    return response;
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, payload.error || `Request failed (${response.status}).`);
  return payload;
}

/** Downloads an authorized file and returns it as a Blob with its file name. */
export async function fetchAuthorizedFile(path) {
  const response = await api(path, { raw: true });
  const disposition = response.headers.get("content-disposition") || "";
  const fileName = disposition.match(/filename="([^"]+)"/)?.[1] || "file";
  return { blob: await response.blob(), fileName };
}

/** Opens an authorized file in a new tab via an object URL. */
export async function openAuthorizedFile(path) {
  const popup = window.open("", "_blank");
  try {
    const { blob } = await fetchAuthorizedFile(path);
    const url = URL.createObjectURL(blob);
    if (popup) popup.location.href = url;
    else window.open(url, "_blank");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) {
    popup?.close();
    throw error;
  }
}

export async function logout() {
  try {
    await api("/api/auth/logout", { method: "POST" });
  } catch {
    // Signing out locally is enough if the API is down.
  }
  clearToken();
  // A full navigation drops the current portal's styles and in-memory keys.
  window.location.replace("/login");
}
