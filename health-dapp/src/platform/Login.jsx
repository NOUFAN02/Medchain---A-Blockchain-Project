import { useState } from "react";
import { ROLE_LABELS, api, pathForRole, setToken } from "./session";
import "./platform.css";

const ROLE_DESCRIPTIONS = {
  owner: "Approve hospital registrations",
  hospital: "Manage doctors, staff, admissions and patient connections",
  "hospital-pending": "Check your hospital's registration status",
  doctor: "Assigned patients, shared records and orders",
  patient: "Your encrypted records and hospital connections",
};

function toHex(text) {
  return `0x${Array.from(new TextEncoder().encode(text), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function walletError(error) {
  if (error?.code === 4001) return "The request was cancelled in MetaMask.";
  if (error?.code === -32002) return "MetaMask already has a request open. Finish it in the extension and try again.";
  return error?.message || "Sign-in failed. Try again.";
}

export default function Login() {
  const params = new URLSearchParams(window.location.search);
  const [mode, setMode] = useState("wallet");
  const [registerHospital, setRegisterHospital] = useState(params.get("intent") === "register-hospital");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(params.get("expired") ? "Your session ended. Sign in again." : "");
  const [choice, setChoice] = useState(null);
  const [staff, setStaff] = useState({ username: "", password: "" });

  async function walletSignIn() {
    if (!window.ethereum) {
      setError("MetaMask was not detected. Install the browser extension to sign in with a wallet.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const [address] = await window.ethereum.request({ method: "eth_requestAccounts" });
      if (!address) throw new Error("No MetaMask account was selected.");
      const challenge = await api("/api/auth/challenge", { method: "POST", body: { address } });
      const signature = await window.ethereum.request({ method: "personal_sign", params: [toHex(challenge.message), address] });
      const { token, session } = await api("/api/auth/wallet", { method: "POST", body: { address, nonce: challenge.nonce, signature } });
      setToken(token);
      if (registerHospital && !session.roles.includes("hospital")) {
        window.location.replace("/hospital/register");
        return;
      }
      if (session.roles.length === 1) {
        window.location.replace(pathForRole(session.role));
        return;
      }
      setChoice(session);
    } catch (signInError) {
      setError(walletError(signInError));
    } finally {
      setBusy(false);
    }
  }

  async function chooseRole(role) {
    setBusy(true);
    setError("");
    try {
      if (role !== choice.role) await api("/api/auth/role", { method: "POST", body: { role } });
      window.location.replace(pathForRole(role));
    } catch (roleError) {
      setError(roleError.message);
      setBusy(false);
    }
  }

  async function staffSignIn(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { token, session } = await api("/api/auth/staff", { method: "POST", body: staff });
      setToken(token);
      window.location.replace(pathForRole(session.role));
    } catch (signInError) {
      setError(signInError.message);
      setBusy(false);
    }
  }

  return (
    <main className="mc-auth">
      <header className="mc-auth-top">
        <a className="mc-brand dark" href="/" aria-label="MedChain home">
          <span className="mc-brand-mark" aria-hidden="true">M</span>
          <span><strong>MedChain</strong><small>Health records platform</small></span>
        </a>
      </header>

      <section className="mc-auth-panel">
        <div className="mc-card">
          {choice ? (
            <>
              <h2>Choose a workspace</h2>
              <p className="mc-muted">This wallet ({choice.address.slice(0, 6)}…{choice.address.slice(-4)}) has more than one role.</p>
              <div className="mc-role-list">
                {choice.roles.map((role) => (
                  <button key={role} type="button" className="mc-role-option" onClick={() => chooseRole(role)} disabled={busy}>
                    <strong>{ROLE_LABELS[role]}</strong>
                    <span>{ROLE_DESCRIPTIONS[role]}</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <h2>Welcome back</h2>
              <p className="mc-muted mc-card-sub">Sign in to MedChain</p>
              <div className="mc-tabs" role="tablist" aria-label="Sign-in method">
                <button type="button" role="tab" aria-selected={mode === "wallet"} className={mode === "wallet" ? "active" : ""} onClick={() => { setMode("wallet"); setError(""); }}>Wallet</button>
                <button type="button" role="tab" aria-selected={mode === "staff"} className={mode === "staff" ? "active" : ""} onClick={() => { setMode("staff"); setError(""); }}>Hospital staff</button>
              </div>

              {mode === "wallet" ? (
                <div role="tabpanel">
                  <p className="mc-muted">Patients, doctors and hospital admins.</p>
                  <label className="mc-check">
                    <input type="checkbox" checked={registerHospital} onChange={(event) => setRegisterHospital(event.target.checked)} />
                    <span>I'm registering a new hospital</span>
                  </label>
                  <button type="button" className="mc-button" onClick={walletSignIn} disabled={busy}>
                    {busy ? "Waiting for MetaMask…" : "Continue with MetaMask"}
                  </button>
                </div>
              ) : (
                <form role="tabpanel" onSubmit={staffSignIn}>
                  <p className="mc-muted">Admission, laboratory and pharmacy.</p>
                  <label className="mc-label" htmlFor="staff-username">Username</label>
                  <input id="staff-username" className="mc-input" autoComplete="username" value={staff.username} onChange={(event) => setStaff((current) => ({ ...current, username: event.target.value }))} required />
                  <label className="mc-label" htmlFor="staff-password">Password</label>
                  <input id="staff-password" className="mc-input" type="password" autoComplete="current-password" value={staff.password} onChange={(event) => setStaff((current) => ({ ...current, password: event.target.value }))} required />
                  <button type="submit" className="mc-button" disabled={busy || !staff.username || !staff.password}>
                    {busy ? "Signing in…" : "Sign in"}
                  </button>
                </form>
              )}
            </>
          )}
          {error && <div className="mc-alert error" role="alert">{error}</div>}
        </div>
        <a className="mc-back-link" href="/">← Back to home</a>
      </section>
    </main>
  );
}
