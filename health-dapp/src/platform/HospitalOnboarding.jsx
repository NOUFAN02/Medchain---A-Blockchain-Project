import { useState } from "react";
import PageShell from "./PageShell";
import { api, pathForRole } from "./session";
import { friendlyWalletError, getMedChainContract } from "./wallet";

export default function HospitalOnboarding({ session: initialSession }) {
  const [session, setSession] = useState(initialSession);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const pendingName = session.profile?.pendingHospitalName;

  async function refresh() {
    const next = await api("/api/auth/refresh", { method: "POST" });
    setSession(next);
    return next;
  }

  async function goTo(role) {
    if (role !== session.role) await api("/api/auth/role", { method: "POST", body: { role } });
    window.location.replace(pathForRole(role));
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const contract = await getMedChainContract({ withSigner: true, expectedAccount: session.address });
      const tx = await contract.requestHospitalRegistration(name.trim());
      setStatus({ type: "info", message: "Waiting for confirmation on Sepolia…" });
      await tx.wait();
      await refresh();
      setStatus({ type: "success", message: "Registration submitted. The platform owner will review it." });
    } catch (error) {
      setStatus({ type: "error", message: friendlyWalletError(error) });
    } finally {
      setBusy(false);
    }
  }

  async function checkStatus() {
    setBusy(true);
    setStatus(null);
    try {
      const next = await refresh();
      if (next.roles.includes("hospital")) {
        await goTo("hospital");
        return;
      }
      setStatus({
        type: next.profile?.pendingHospitalName ? "info" : "error",
        message: next.profile?.pendingHospitalName ? "Still waiting for the platform owner to approve this hospital." : "The registration was rejected. You can submit a new one.",
      });
    } catch (error) {
      setStatus({ type: "error", message: error.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageShell title="Hospital registration" subtitle="Hospitals are approved by the MedChain platform owner before they become active." account={session.address}>
      {status && <div className={`mc-alert ${status.type}`} role="status">{status.message}</div>}
      <section className="mc-card wide">
        {pendingName ? (
          <>
            <h2>{pendingName}</h2>
            <p className="mc-muted">Your registration is on-chain and waiting for approval. Once approved, this wallet opens the hospital administration workspace.</p>
            <button type="button" className="mc-button" onClick={checkStatus} disabled={busy}>{busy ? "Checking…" : "Check approval status"}</button>
          </>
        ) : (
          <form onSubmit={submit}>
            <h2>Register your hospital</h2>
            <p className="mc-muted">This wallet becomes the hospital administrator. The name is public and must be unique.</p>
            <label className="mc-label" htmlFor="hospital-name">Hospital name</label>
            <input id="hospital-name" className="mc-input" maxLength={100} placeholder="e.g. Riverside General Hospital" value={name} onChange={(event) => setName(event.target.value)} required />
            <button type="submit" className="mc-button" disabled={busy || !name.trim()}>{busy ? "Submitting…" : "Submit for approval"}</button>
          </form>
        )}
      </section>
      {session.roles.includes("patient") && (
        <p className="mc-muted small">
          Here as a patient? <button type="button" className="mc-link" onClick={() => goTo("patient")}>Open the patient portal</button>
        </p>
      )}
    </PageShell>
  );
}
