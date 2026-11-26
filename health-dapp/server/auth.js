import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { verifyMessage } from "ethers";
import { resolveWalletRoles } from "./chain.js";

export const STAFF_ROLES = ["admission", "lab", "pharmacy"];
const SESSION_LIFETIME_MS = 8 * 60 * 60 * 1000;
const CHALLENGE_LIFETIME_MS = 5 * 60 * 1000;
const MAX_CHALLENGES = 10_000;
const MAX_SESSIONS = 20_000;
const DUMMY_PASSWORD = hashPassword("medchain-dummy-password");

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function hashPassword(password, salt = randomBytes(16).toString("hex")) {
  return { salt, hash: scryptSync(password, salt, 64).toString("hex") };
}

export function verifyPassword(password, stored) {
  const record = stored?.salt && stored?.hash ? stored : DUMMY_PASSWORD;
  const expected = Buffer.from(record.hash, "hex");
  const actual = scryptSync(String(password), record.salt, 64);
  const matches = expected.length === actual.length && timingSafeEqual(expected, actual);
  return matches && record !== DUMMY_PASSWORD;
}

export const isWallet = (value) => typeof value === "string" && /^0x[a-fA-F0-9]{40}$/.test(value);

function publicSession(session) {
  return {
    kind: session.kind,
    role: session.role,
    roles: session.roles,
    address: session.address || null,
    username: session.username || null,
    name: session.name || null,
    hospitalAddress: session.hospitalAddress || null,
    hospitalName: session.hospitalName || null,
    profile: session.profile || {},
    expiresAt: session.expiresAt,
  };
}

export function createAuth({ store, chain, now = () => Date.now() }) {
  const challenges = new Map();
  const sessions = new Map();

  function prune(map) {
    const current = now();
    for (const [key, value] of map) {
      if (value.expiresAt <= current) map.delete(key);
    }
  }

  /** Fills role-dependent fields (hospital scope, display name) for a wallet session. */
  function applyRole(session, role) {
    session.role = role;
    const profile = session.profile || {};
    if (role === "hospital") {
      session.hospitalAddress = session.address;
      session.hospitalName = profile.hospitalName;
      session.name = profile.hospitalName;
    } else if (role === "doctor") {
      session.hospitalAddress = profile.doctorHospitalAddress;
      session.hospitalName = profile.doctorHospitalName;
      session.name = profile.doctorName;
    } else {
      session.hospitalAddress = null;
      session.hospitalName = null;
      session.name = role === "hospital-pending" ? profile.pendingHospitalName : null;
    }
  }

  function createSession(fields) {
    prune(sessions);
    if (sessions.size >= MAX_SESSIONS) throw new HttpError(503, "Too many active sessions. Try again shortly.");
    const token = randomBytes(32).toString("hex");
    const session = { ...fields, token, expiresAt: now() + SESSION_LIFETIME_MS };
    sessions.set(token, session);
    return { token, session: publicSession(session) };
  }

  return {
    createChallenge(address) {
      if (!isWallet(address)) throw new HttpError(400, "A valid wallet address is required.");
      prune(challenges);
      if (challenges.size >= MAX_CHALLENGES) throw new HttpError(503, "Too many pending sign-ins. Try again shortly.");
      const nonce = randomBytes(16).toString("hex");
      const message = [
        "Sign in to MedChain",
        "",
        `Wallet: ${address.toLowerCase()}`,
        `Nonce: ${nonce}`,
        `Issued at: ${new Date(now()).toISOString()}`,
        "",
        "Signing proves you control this wallet. It does not send a transaction or cost gas.",
      ].join("\n");
      challenges.set(nonce, { address: address.toLowerCase(), message, expiresAt: now() + CHALLENGE_LIFETIME_MS });
      return { nonce, message };
    },

    async walletLogin({ address, nonce, signature }) {
      const challenge = typeof nonce === "string" ? challenges.get(nonce) : null;
      // Challenges are single-use, even when verification fails.
      if (challenge) challenges.delete(nonce);
      if (!challenge || challenge.expiresAt <= now() || !isWallet(address) || challenge.address !== address.toLowerCase()) {
        throw new HttpError(401, "This sign-in request has expired. Try again.");
      }
      let signer = "";
      try {
        signer = verifyMessage(challenge.message, signature).toLowerCase();
      } catch {
        signer = "";
      }
      if (signer !== challenge.address) throw new HttpError(401, "The wallet signature could not be verified.");

      const { roles, profile } = await resolveWalletRoles(chain, signer);
      const session = { kind: "wallet", address: signer, roles, profile };
      applyRole(session, roles[0]);
      return createSession(session);
    },

    async staffLogin({ username, password }) {
      const account = typeof username === "string" ? store.data.staffAccounts[username.trim().toLowerCase()] : null;
      if (!verifyPassword(typeof password === "string" ? password : "", account)) {
        throw new HttpError(401, "Invalid username or password.");
      }
      const hospital = await chain.getHospital(account.hospitalAddress);
      if (!hospital?.isActive) throw new HttpError(403, "This hospital is not active on MedChain.");
      return createSession({
        kind: "staff",
        username: account.username,
        name: account.name,
        role: account.role,
        roles: [account.role],
        hospitalAddress: account.hospitalAddress,
        hospitalName: hospital.name,
        profile: {},
      });
    },

    /** Returns the session for a request, or null. */
    getSession(request) {
      const header = String(request.headers.authorization || "");
      const match = header.match(/^Bearer ([a-f0-9]{64})$/);
      if (!match) return null;
      const session = sessions.get(match[1]);
      if (!session) return null;
      if (session.expiresAt <= now()) {
        sessions.delete(match[1]);
        return null;
      }
      return session;
    },

    /**
     * Re-checks on-chain standing so a deactivated hospital, a removed doctor or
     * a deleted staff account loses access mid-session (reads are cached briefly).
     */
    async revalidate(session) {
      if (session.kind === "staff") {
        const account = store.data.staffAccounts[session.username.toLowerCase()];
        const hospital = await chain.getHospital(session.hospitalAddress);
        return Boolean(account && account.hospitalAddress === session.hospitalAddress && hospital?.isActive);
      }
      if (session.role === "hospital") return Boolean((await chain.getHospital(session.address))?.isActive);
      if (session.role === "doctor") {
        const doctor = await chain.getDoctor(session.address);
        if (!doctor || doctor.hospitalAdmin !== session.hospitalAddress) return false;
        return Boolean((await chain.getHospital(doctor.hospitalAdmin))?.isActive);
      }
      if (session.role === "owner") return (await chain.getOwner()) === session.address;
      return true;
    },

    selectRole(session, role) {
      if (!session.roles.includes(role)) throw new HttpError(403, "This wallet does not have that role.");
      applyRole(session, role);
      return publicSession(session);
    },

    async refresh(session) {
      if (session.kind !== "wallet") return publicSession(session);
      chain.invalidate(session.address);
      const { roles, profile } = await resolveWalletRoles(chain, session.address);
      session.roles = roles;
      session.profile = profile;
      applyRole(session, roles.includes(session.role) ? session.role : roles[0]);
      return publicSession(session);
    },

    logout(session) {
      sessions.delete(session.token);
    },

    endStaffSessions(username) {
      for (const [token, session] of sessions) {
        if (session.kind === "staff" && session.username.toLowerCase() === username.toLowerCase()) sessions.delete(token);
      }
    },

    publicSession,
  };
}
