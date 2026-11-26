import { useCallback, useEffect, useState } from "react";
import { ethers } from "ethers";
import PageShell from "./PageShell";
import { friendlyWalletError, getMedChainContract, switchToSepolia } from "./wallet";

export default function OwnerPortal({ session }) {
  const [pending, setPending] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [status, setStatus] = useState(null);
  const [lookupAddress, setLookupAddress] = useState("");
  const [lookup, setLookup] = useState(null);

  const loadPending = useCallback(async () => {
    setLoading(true);
    try {
      const contract = await getMedChainContract();
      const [admins, names] = await contract.getPendingHospitals();
      setPending(admins.map((admin, index) => ({ admin, name: names[index] })));
    } catch (error) {
      setStatus({ type: "error", message: friendlyWalletError(error) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPending();
  }, [loadPending]);

  async function send(label, action) {
    setBusy(label);
    setStatus(null);
    try {
      const contract = await getMedChainContract({ withSigner: true, expectedAccount: session.address });
      const tx = await action(contract);
      setStatus({ type: "info", message: "Waiting for confirmation on Sepolia…" });
      await tx.wait();
      setStatus({ type: "success", message: `${label} confirmed.` });
      await loadPending();
      return true;
    } catch (error) {
      setStatus({ type: "error", message: friendlyWalletError(error) });
      return false;
    } finally {
      setBusy("");
    }
  }

  async function lookupHospital(event) {
    event.preventDefault();
    setLookup(null);
    if (!ethers.isAddress(lookupAddress)) {
      setStatus({ type: "error", message: "Enter a valid hospital administrator address." });
      return;
    }
    try {
      const contract = await getMedChainContract();
      const hospital = await contract.hospitals(lookupAddress);
      setLookup({ address: lookupAddress, name: hospital.name, isActive: hospital.isActive });
    } catch (error) {
      setStatus({ type: "error", message: friendlyWalletError(error) });
    }
  }

  return (
    <PageShell title="Platform owner" subtitle="Approve new hospitals before they can credential doctors or contact patients." account={session.address}>
      {status && <div className={`mc-alert ${status.type}`} role="status">{status.message}</div>}

      <section className="mc-card wide">
        <div className="mc-card-header">
          <div>
            <h2>Pending hospital registrations</h2>
            <p className="mc-muted">Verify each institution off-chain before approving it.</p>
          </div>
          <button type="button" className="mc-button secondary small" onClick={loadPending} disabled={loading}>Refresh</button>
        </div>
        {loading ? <p className="mc-muted">Loading from Sepolia…</p> : pending.length === 0 ? (
          <p className="mc-empty">No registrations are waiting for approval.</p>
        ) : (
          <div className="mc-table-wrap">
            <table className="mc-table">
              <thead><tr><th>Hospital</th><th>Administrator wallet</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {pending.map((item) => (
                  <tr key={item.admin}>
                    <td><strong>{item.name}</strong></td>
                    <td><code>{item.admin}</code></td>
                    <td className="mc-actions">
                      <button type="button" className="mc-button small" disabled={Boolean(busy)} onClick={() => send(`Approval of ${item.name}`, (contract) => contract.approveHospital(item.admin))}>Approve</button>
                      <button type="button" className="mc-button danger small" disabled={Boolean(busy)} onClick={() => send(`Rejection of ${item.name}`, (contract) => contract.rejectHospital(item.admin))}>Reject</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mc-card wide">
        <h2>Deactivate a hospital</h2>
        <p className="mc-muted">Deactivation immediately ends the hospital's patient connections and its staff and doctor access.</p>
        <form className="mc-inline-form" onSubmit={lookupHospital}>
          <input className="mc-input" placeholder="Hospital administrator wallet (0x…)" value={lookupAddress} onChange={(event) => setLookupAddress(event.target.value.trim())} aria-label="Hospital administrator wallet" />
          <button type="submit" className="mc-button secondary">Look up</button>
        </form>
        {lookup && (
          <div className="mc-lookup">
            {lookup.name ? (
              <>
                <span><strong>{lookup.name}</strong> · {lookup.isActive ? "Active" : "Inactive"}</span>
                {lookup.isActive && (
                  <button type="button" className="mc-button danger small" disabled={Boolean(busy)} onClick={async () => {
                    if (!window.confirm(`Deactivate ${lookup.name}? This cannot be undone from the app.`)) return;
                    if (await send(`Deactivation of ${lookup.name}`, (contract) => contract.deactivateHospital(lookup.address))) setLookup({ ...lookup, isActive: false });
                  }}>Deactivate</button>
                )}
              </>
            ) : <span className="mc-muted">No hospital is registered for this wallet.</span>}
          </div>
        )}
      </section>

      <p className="mc-muted small">
        Wrong network? <button type="button" className="mc-link" onClick={() => switchToSepolia().then(loadPending).catch((error) => setStatus({ type: "error", message: friendlyWalletError(error) }))}>Switch MetaMask to Sepolia</button>
      </p>
    </PageShell>
  );
}
