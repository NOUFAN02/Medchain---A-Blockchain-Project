import { useCallback, useEffect, useState } from "react";
import { ethers } from "ethers";
import { decryptFile, getOrCreateDoctorIdentity, unwrapFileKeyForDoctor } from "../fileCrypto";
import { SecureViewer } from "../patient/SecureViewer";
import { fetchFromIpfs } from "../platform/ipfs";
import { api, openAuthorizedFile } from "../platform/session";
import { friendlyWalletError, getMedChainContract } from "../platform/wallet";
import { isValidEthereumAddress, shortenAddress } from "./utils";

const emptyPatient = { mrn: "", fullName: "", age: "", place: "", sex: "", phone: "", insurance: "", wallet: "" };
const emptyAppointment = { patientId: "", doctorWallet: "", date: "", time: "", reason: "" };
const MEDICINE_OPTIONS = ["Paracetamol 500 mg", "Amoxicillin 500 mg", "Ibuprofen 400 mg", "Cetirizine 10 mg", "Metformin 500 mg", "Omeprazole 20 mg", "Salbutamol inhaler", "Vitamin D3 1000 IU"];
const LAB_TEST_OPTIONS = ["Complete Blood Count (CBC)", "Blood glucose - fasting", "X-ray chest", "Liver function test", "Kidney function test", "Thyroid profile", "ECG", "Ultrasound abdomen"];
const LAB_STATUSES = ["Sent", "Sample Collected", "In Analysis", "Completed"];
const PHARMACY_STATUSES = ["Sent", "Dispensing", "Completed"];
const RESULT_FILE_TYPES = "image/jpeg,image/png,image/webp,image/gif,application/pdf,.dcm,application/dicom";

export default function HMSModules({ module, session, doctors, patients, setStatus, onPatientsChanged, onAddDoctor }) {
  const [patientForm, setPatientForm] = useState(emptyPatient);
  const [appointments, setAppointments] = useState([]);
  const [appointmentForm, setAppointmentForm] = useState(emptyAppointment);
  const [orders, setOrders] = useState([]);
  const [resultDrafts, setResultDrafts] = useState({});
  const [labResultFiles, setLabResultFiles] = useState({});
  const [sendingLabResult, setSendingLabResult] = useState("");

  // Doctor workspace
  const [doctorPatients, setDoctorPatients] = useState([]);
  const [doctorPatientId, setDoctorPatientId] = useState("");
  const [accessibleRecords, setAccessibleRecords] = useState([]);
  const [loadingPatientRecords, setLoadingPatientRecords] = useState(false);
  const [viewerDoc, setViewerDoc] = useState(null);
  const [openingCid, setOpeningCid] = useState("");
  const [selectedMedicines, setSelectedMedicines] = useState([]);
  const [selectedLabTests, setSelectedLabTests] = useState([]);
  const [pharmacyItem, setPharmacyItem] = useState("");
  const [labItems, setLabItems] = useState("");
  const [doctorKeyState, setDoctorKeyState] = useState("checking"); // checking | registered | missing | mismatch | unavailable
  const [registeringKey, setRegisteringKey] = useState(false);

  const showError = useCallback((error) => setStatus({ type: "error", msg: friendlyWalletError(error), txHash: "" }), [setStatus]);
  const showSuccess = useCallback((msg) => setStatus({ type: "success", msg, txHash: "" }), [setStatus]);

  const loadOrders = useCallback(async () => {
    const type = module === "lab" ? "lab" : module === "pharmacy" ? "pharmacy" : "";
    try {
      const list = await api(`/api/hms/orders${type ? `?type=${type}` : ""}`);
      setOrders(Array.isArray(list) ? list : []);
    } catch (error) {
      showError(error);
    }
  }, [module, showError]);

  const loadDoctorPatients = useCallback(async () => {
    try {
      const list = await api("/api/hms/patients?fresh=1");
      setDoctorPatients(Array.isArray(list) ? list : []);
    } catch (error) {
      showError(error);
    }
  }, [showError]);

  /** Compares this browser's doctor key with the one registered on-chain. */
  const checkDoctorKey = useCallback(async () => {
    try {
      const contract = await getMedChainContract();
      const onChainKey = await contract.providerPublicKeys(session.address);
      if (onChainKey === "0x" || ethers.getBytes(onChainKey).length !== 65) {
        setDoctorKeyState("missing");
        return;
      }
      const identity = await getOrCreateDoctorIdentity(session.address);
      setDoctorKeyState(ethers.hexlify(identity.publicKey) === ethers.hexlify(onChainKey) ? "registered" : "mismatch");
    } catch {
      setDoctorKeyState("unavailable");
    }
  }, [session.address]);

  useEffect(() => {
    if (module === "appointments") api("/api/hms/appointments").then(setAppointments).catch(showError);
    if (["lab", "pharmacy", "doctor-workspace"].includes(module)) loadOrders();
    if (module === "doctor-workspace") {
      loadDoctorPatients();
      checkDoctorKey();
    }
  }, [module, loadOrders, loadDoctorPatients, checkDoctorKey, showError]);

  function updatePatientField(key, value) { setPatientForm((current) => ({ ...current, [key]: value })); }
  function updateAppointment(key, value) { setAppointmentForm((current) => ({ ...current, [key]: value })); }

  // ----- Admission ---------------------------------------------------------

  async function registerPatient(event) {
    event.preventDefault();
    if (!isValidEthereumAddress(patientForm.wallet)) {
      setStatus({ type: "error", msg: "Enter a valid patient Ethereum wallet address.", txHash: "" });
      return;
    }
    try {
      const created = await api("/api/hms/patients", { method: "POST", body: { ...patientForm, age: Number(patientForm.age) } });
      setPatientForm(emptyPatient);
      await onPatientsChanged?.();
      showSuccess(`${created.fullName} registered as ${created.mrn}. Assign a doctor in Patient Connections${session.role === "hospital" ? " and send the connection request" : ""}.`);
    } catch (error) {
      showError(error);
    }
  }

  async function bookAppointment(event) {
    event.preventDefault();
    try {
      const created = await api("/api/hms/appointments", { method: "POST", body: appointmentForm });
      setAppointments((current) => [created, ...current]);
      setAppointmentForm(emptyAppointment);
      showSuccess(`Appointment ${created.id} scheduled.`);
    } catch (error) {
      showError(error);
    }
  }

  // ----- Laboratory & pharmacy ----------------------------------------------

  async function updateOrder(orderId, body) {
    try {
      const updated = await api(`/api/hms/orders/${encodeURIComponent(orderId)}`, { method: "PATCH", body });
      setOrders((current) => current.map((order) => (order.id === orderId ? updated : order)));
      showSuccess(`${orderId} updated.${updated.status === "Completed" && updated.type === "lab" ? " The result was sent to the doctor and a copy was queued for patient approval." : ""}`);
    } catch (error) {
      showError(error);
    }
  }

  async function uploadLabResult(order) {
    const selectedFile = labResultFiles[order.id];
    if (!selectedFile) {
      setStatus({ type: "error", msg: "Attach an image, PDF, or DICOM result file before sending the lab result.", txHash: "" });
      return;
    }
    setSendingLabResult(order.id);
    try {
      await api(`/api/hms/orders/${encodeURIComponent(order.id)}/result-file`, {
        method: "POST",
        body: selectedFile,
        headers: { "Content-Type": selectedFile.type || "application/octet-stream", "X-File-Name": encodeURIComponent(selectedFile.name) },
      });
      await updateOrder(order.id, { status: "Completed", result: resultDrafts[order.id] ?? order.result ?? "" });
      setLabResultFiles((current) => {
        const next = { ...current };
        delete next[order.id];
        return next;
      });
      showSuccess(`Result file ${selectedFile.name} was encrypted at rest and sent to the doctor. A patient approval copy was created.`);
    } catch (error) {
      showError(error);
    } finally {
      setSendingLabResult("");
    }
  }

  async function openResultFile(order) {
    try {
      await openAuthorizedFile(`/api/hms/orders/${encodeURIComponent(order.id)}/result-file`);
    } catch (error) {
      showError(error);
    }
  }

  // ----- Doctor -------------------------------------------------------------

  async function registerDoctorKey() {
    setRegisteringKey(true);
    try {
      const identity = await getOrCreateDoctorIdentity(session.address);
      const contract = await getMedChainContract({ withSigner: true, expectedAccount: session.address });
      const tx = await contract.registerProviderPublicKey(ethers.hexlify(identity.publicKey));
      await tx.wait();
      setDoctorKeyState("registered");
      showSuccess("Encryption key registered. Patients can now share records with you.");
    } catch (error) {
      showError(error);
    } finally {
      setRegisteringKey(false);
    }
  }

  async function selectDoctorPatient(patientId) {
    setDoctorPatientId(patientId);
    setSelectedMedicines([]);
    setSelectedLabTests([]);
    setAccessibleRecords([]);
    const patient = doctorPatients.find((item) => item.id === patientId);
    if (!patient) return;
    setLoadingPatientRecords(true);
    try {
      const contract = await getMedChainContract();
      const cids = [];
      const patientCid = await contract.recordCID(patient.wallet);
      if (patientCid) cids.push({ cid: patientCid, label: "Patient health record" });
      const resultCount = Number(await contract.getResultCount(patient.wallet));
      for (let index = 0; index < resultCount; index += 1) {
        const result = await contract.getResult(patient.wallet, index);
        if (!cids.some((item) => item.cid === result.cid)) cids.push({ cid: result.cid, label: result.resultType || "Shared record" });
      }
      const records = [];
      for (const item of cids) {
        if (await contract.checkRecordAccess(patient.wallet, session.address, item.cid)) records.push(item);
      }
      setAccessibleRecords(records);
    } catch (error) {
      showError(error);
    } finally {
      setLoadingPatientRecords(false);
    }
  }

  /**
   * Decrypts a patient-shared record in this browser and opens it in the
   * protected viewer: fetch the doctor key bundle from the contract, unwrap the
   * file key with this browser's private key, log the access on-chain, then
   * decrypt the IPFS envelope. Plaintext stays in memory only.
   */
  async function openSecureRecord(record) {
    const patient = doctorPatients.find((item) => item.id === doctorPatientId);
    if (!patient) return;
    setOpeningCid(record.cid);
    try {
      const identity = await getOrCreateDoctorIdentity(session.address);
      const contract = await getMedChainContract({ withSigner: true, expectedAccount: session.address });
      const bundle = await contract.getKeyBundle(patient.wallet, record.cid);
      let fileKey;
      try {
        fileKey = await unwrapFileKeyForDoctor({
          patientAddress: patient.wallet,
          doctorAddress: session.address,
          cid: record.cid,
          doctorPrivateKey: identity.privateKey,
          ephemeralPublicKey: ethers.getBytes(bundle.ephemeralPublicKey),
          encryptedFileKey: ethers.getBytes(bundle.encryptedFileKey),
          iv: ethers.getBytes(bundle.iv),
          salt: ethers.getBytes(bundle.salt),
        });
      } catch {
        throw new Error("This browser's encryption key cannot open this record. It was shared with a key registered in another browser; register your key here and ask the patient to share it again.");
      }
      setStatus({ type: "info", msg: "Confirm the on-chain access log in MetaMask to open the record.", txHash: "" });
      const logTx = await contract.logRecordAccess(patient.wallet, record.cid);
      await logTx.wait();
      const decrypted = await decryptFile(await fetchFromIpfs(record.cid), fileKey);
      const isText = decrypted.blob.type?.startsWith("text/") || decrypted.blob.type === "application/json" || /\.(txt|json|csv|md|log)$/i.test(decrypted.fileName || "");
      const textContent = isText ? await decrypted.blob.text().catch(() => null) : null;
      setViewerDoc((current) => {
        if (current?.objectUrl) URL.revokeObjectURL(current.objectUrl);
        return {
          cid: record.cid,
          blob: decrypted.blob,
          fileName: decrypted.fileName,
          contentType: decrypted.blob.type || "application/octet-stream",
          size: decrypted.blob.size,
          textContent,
          objectUrl: URL.createObjectURL(decrypted.blob),
          openedAt: new Date().toISOString(),
        };
      });
      setStatus({ type: "success", msg: `Opened ${decrypted.fileName} in view-only mode. The access was logged on-chain.`, txHash: logTx.hash });
    } catch (error) {
      showError(error);
    } finally {
      setOpeningCid("");
    }
  }

  function closeViewer() {
    setViewerDoc((current) => {
      if (current?.objectUrl) URL.revokeObjectURL(current.objectUrl);
      return null;
    });
  }

  async function createOrder(type) {
    const patient = doctorPatients.find((item) => item.id === doctorPatientId);
    const freeText = type === "lab" ? labItems : pharmacyItem;
    const selected = type === "lab" ? selectedLabTests : selectedMedicines;
    const items = [...selected, ...freeText.split("\n").map((item) => item.trim()).filter(Boolean)];
    if (!patient || !items.length) {
      setStatus({ type: "error", msg: `Select a patient and at least one ${type === "lab" ? "lab or X-ray test" : "medicine"}.`, txHash: "" });
      return;
    }
    try {
      const order = await api("/api/hms/orders", { method: "POST", body: { type, patientId: patient.id, items } });
      setOrders((current) => [order, ...current]);
      if (type === "lab") {
        setLabItems("");
        setSelectedLabTests([]);
        showSuccess(`Lab order ${order.id} sent to the laboratory.`);
      } else {
        setPharmacyItem("");
        setSelectedMedicines([]);
        showSuccess(`Prescription ${order.id} sent to the pharmacy and to the patient's approval queue.`);
      }
    } catch (error) {
      showError(error);
    }
  }

  // ----- Views --------------------------------------------------------------

  if (module === "registration") {
    return <div className="panel-card">
      <div className="panel-header"><div className="panel-title-group"><h3>Patient Registration</h3><p>Reception intake and MedChain wallet linkage</p></div>{onAddDoctor && <button className="btn-secondary" type="button" onClick={onAddDoctor}>+ Add Doctor</button>}</div>
      <div className="panel-body">
        <form onSubmit={registerPatient} className="form-grid">
          <div className="form-group"><label className="form-label" htmlFor="reg-name">Patient name <span className="req">*</span></label><input id="reg-name" className="form-control" value={patientForm.fullName} onChange={(e) => updatePatientField("fullName", e.target.value)} maxLength={120} required /></div>
          <div className="form-group"><label className="form-label" htmlFor="reg-mrn">Medical record number</label><input id="reg-mrn" className="form-control" placeholder="Auto-generated if blank" value={patientForm.mrn} onChange={(e) => updatePatientField("mrn", e.target.value)} maxLength={40} /></div>
          <div className="form-group"><label className="form-label" htmlFor="reg-age">Age <span className="req">*</span></label><input id="reg-age" className="form-control" type="number" min="0" max="150" step="1" value={patientForm.age} onChange={(e) => updatePatientField("age", e.target.value)} required /></div>
          <div className="form-group"><label className="form-label" htmlFor="reg-place">Place / address <span className="req">*</span></label><input id="reg-place" className="form-control" value={patientForm.place} onChange={(e) => updatePatientField("place", e.target.value)} maxLength={200} required /></div>
          <div className="form-group"><label className="form-label" htmlFor="reg-phone">Phone number <span className="req">*</span></label><input id="reg-phone" className="form-control" value={patientForm.phone} onChange={(e) => updatePatientField("phone", e.target.value)} maxLength={40} required /></div>
          <div className="form-group"><label className="form-label" htmlFor="reg-sex">Sex</label><select id="reg-sex" className="form-control" value={patientForm.sex} onChange={(e) => updatePatientField("sex", e.target.value)}><option value="">Select</option><option>Female</option><option>Male</option><option>Intersex</option><option>Prefer not to say</option></select></div>
          <div className="form-group"><label className="form-label" htmlFor="reg-insurance">Insurance / payer</label><input id="reg-insurance" className="form-control" value={patientForm.insurance} onChange={(e) => updatePatientField("insurance", e.target.value)} maxLength={120} /></div>
          <div className="form-group"><label className="form-label" htmlFor="reg-wallet">MedChain wallet <span className="req">*</span></label><input id="reg-wallet" className={`form-control ${patientForm.wallet ? (isValidEthereumAddress(patientForm.wallet) ? "is-valid" : "is-invalid") : ""}`} placeholder="0x..." value={patientForm.wallet} onChange={(e) => updatePatientField("wallet", e.target.value.trim())} required /></div>
          <div className="form-group form-grid-full"><button className="btn-primary" type="submit">Register Patient</button></div>
        </form>
      </div>
      <div className="panel-header" style={{ borderTop: "1px solid var(--border-subtle)" }}><div className="panel-title-group"><h3>Registered Patients ({patients.length})</h3><p>Stored on the hospital's HMS server</p></div></div>
      <div className="data-table-wrapper">{patients.length ? <table className="his-table"><thead><tr><th>MRN</th><th>Patient</th><th>Age</th><th>Place</th><th>Doctor</th><th>Wallet</th><th>Phone</th></tr></thead><tbody>{patients.map((patient) => <tr key={patient.id}><td><code>{patient.mrn}</code></td><td>{patient.fullName}</td><td>{patient.age}</td><td>{patient.place}</td><td>{patient.assignedDoctorName || "—"}</td><td>{shortenAddress(patient.wallet)}</td><td>{patient.phone || "—"}</td></tr>)}</tbody></table> : <div className="empty-state"><h4>No patients registered</h4><p>Use the reception form above to register a patient.</p></div>}</div>
    </div>;
  }

  if (module === "appointments") {
    return <div className="panel-card"><div className="panel-header"><div className="panel-title-group"><h3>Appointment Scheduling</h3><p>Book a patient with an on-chain registered physician</p></div></div><div className="panel-body"><form onSubmit={bookAppointment} className="form-grid">
      <div className="form-group"><label className="form-label" htmlFor="apt-patient">Patient</label><select id="apt-patient" className="form-control" value={appointmentForm.patientId} onChange={(e) => updateAppointment("patientId", e.target.value)} required><option value="">Select patient</option>{patients.map((patient) => <option key={patient.id} value={patient.id}>{patient.fullName} ({patient.mrn})</option>)}</select></div>
      <div className="form-group"><label className="form-label" htmlFor="apt-doctor">Doctor</label><select id="apt-doctor" className="form-control" value={appointmentForm.doctorWallet} onChange={(e) => updateAppointment("doctorWallet", e.target.value)} required><option value="">Select doctor</option>{doctors.map((doctor) => <option key={doctor.wallet} value={doctor.wallet}>{doctor.name} — {doctor.specialty}</option>)}</select></div>
      <div className="form-group"><label className="form-label" htmlFor="apt-date">Date</label><input id="apt-date" className="form-control" type="date" value={appointmentForm.date} onChange={(e) => updateAppointment("date", e.target.value)} required /></div>
      <div className="form-group"><label className="form-label" htmlFor="apt-time">Time</label><input id="apt-time" className="form-control" type="time" value={appointmentForm.time} onChange={(e) => updateAppointment("time", e.target.value)} required /></div>
      <div className="form-group form-grid-full"><label className="form-label" htmlFor="apt-reason">Reason / service</label><input id="apt-reason" className="form-control" value={appointmentForm.reason} onChange={(e) => updateAppointment("reason", e.target.value)} maxLength={200} /></div>
      <div className="form-group form-grid-full"><button className="btn-primary" type="submit">Schedule Appointment</button></div>
    </form></div><div className="panel-header" style={{ borderTop: "1px solid var(--border-subtle)" }}><div className="panel-title-group"><h3>Appointments ({appointments.length})</h3></div></div><div className="data-table-wrapper">{appointments.length ? <table className="his-table"><thead><tr><th>ID</th><th>Patient</th><th>Doctor</th><th>Date & Time</th><th>Reason</th><th>Status</th></tr></thead><tbody>{appointments.map((item) => <tr key={item.id}><td><code>{item.id}</code></td><td>{item.patientName}</td><td>{item.doctorName || shortenAddress(item.doctorWallet)}</td><td>{item.date} {item.time}</td><td>{item.reason || "—"}</td><td><span className="status-pill-active">{item.status}</span></td></tr>)}</tbody></table> : <div className="empty-state"><h4>No appointments scheduled</h4></div>}</div></div>;
  }

  if (module === "doctor-workspace") {
    const selectedPatient = doctorPatients.find((patient) => patient.id === doctorPatientId);
    const patientLabResults = selectedPatient ? orders.filter((order) => order.type === "lab" && order.patientId === selectedPatient.id && order.status === "Completed") : [];
    const keyMessages = {
      checking: "Checking your encryption key…",
      registered: "Registered on-chain and available in this browser.",
      missing: "Not registered yet. Patients cannot share records with you until you register it.",
      mismatch: "This browser holds a different key from the one on-chain (registered in another browser). Register again to use this browser; patients will need to re-share records.",
      unavailable: "Could not check the key. Make sure MetaMask is on Sepolia.",
    };
    return <div>
      <div className="panel-card" style={{ marginBottom: "20px" }}>
        <div className="panel-header">
          <div className="panel-title-group"><h3>Record Decryption Key</h3><p>{keyMessages[doctorKeyState]}</p></div>
          {doctorKeyState !== "registered" && doctorKeyState !== "checking" && (
            <button className="btn-primary" type="button" onClick={registerDoctorKey} disabled={registeringKey}>{registeringKey ? "Registering…" : doctorKeyState === "mismatch" ? "Re-register for this browser" : "Register encryption key"}</button>
          )}
        </div>
      </div>

      <div className="panel-card">
        <div className="panel-header"><div className="panel-title-group"><h3>Assigned Patients ({doctorPatients.length})</h3><p>Patients assigned to you whose hospital connection is active on-chain</p></div><button className="btn-secondary" type="button" onClick={loadDoctorPatients}>Refresh</button></div>
        <div className="data-table-wrapper">{doctorPatients.length ? <table className="his-table"><thead><tr><th>MRN</th><th>Name</th><th>Age</th><th>Place</th><th>Phone</th><th>Wallet</th></tr></thead><tbody>{doctorPatients.map((patient) => <tr key={patient.id} style={{ cursor: "pointer", background: doctorPatientId === patient.id ? "#eaf6f5" : undefined }} onClick={() => selectDoctorPatient(patient.id)} onKeyDown={(e) => { if (e.key === "Enter") selectDoctorPatient(patient.id); }} tabIndex={0}><td><code>{patient.mrn}</code></td><td><strong>{patient.fullName}</strong></td><td>{patient.age}</td><td>{patient.place}</td><td>{patient.phone}</td><td>{shortenAddress(patient.wallet)}</td></tr>)}</tbody></table> : <div className="empty-state"><h4>No active patients</h4><p>Patients appear here once they are assigned to you and approve the hospital's connection request.</p></div>}</div>
      </div>

      {selectedPatient && <div className="panel-card" style={{ marginTop: "20px" }}><div className="panel-header"><div className="panel-title-group"><h3>Patient Workspace — {selectedPatient.fullName}</h3><p>{selectedPatient.mrn} • Age {selectedPatient.age} • {selectedPatient.place} • {selectedPatient.phone}</p></div></div>
        <div className="panel-body">
          <div className="panel-card"><div className="panel-header"><div className="panel-title-group"><h3>Patient-authorized records</h3><p>Records the patient has shared with your wallet</p></div></div><div className="panel-body">{loadingPatientRecords ? <p>Loading active record grants…</p> : accessibleRecords.length ? <div className="data-table-wrapper"><table className="his-table"><thead><tr><th>Record</th><th>IPFS CID</th><th>Access</th><th>Action</th></tr></thead><tbody>{accessibleRecords.map((record) => <tr key={record.cid}><td>{record.label.replaceAll("_", " ")}</td><td><code>{shortenAddress(record.cid, 10, 6)}</code></td><td><span className="status-pill-active">Active grant</span></td><td><button className="btn-primary" type="button" disabled={Boolean(openingCid)} onClick={() => openSecureRecord(record)}>{openingCid === record.cid ? "Decrypting…" : "Open secure record"}</button></td></tr>)}</tbody></table></div> : <div className="empty-state"><h4>No active records shared</h4><p>The patient has not granted your wallet access to any uploaded records.</p></div>}</div></div>
          <div className="panel-card" style={{ marginTop: "20px" }}><div className="panel-header"><div className="panel-title-group"><h3>Laboratory & X-ray Results</h3><p>Completed reports for your orders</p></div></div><div className="panel-body">{patientLabResults.length ? <div className="data-table-wrapper"><table className="his-table"><thead><tr><th>Order</th><th>Tests</th><th>Result</th><th>Result file</th></tr></thead><tbody>{patientLabResults.map((order) => <tr key={order.id}><td><code>{order.id}</code></td><td>{order.items?.join(", ")}</td><td><strong>{order.result || "Completed"}</strong></td><td>{order.resultFile ? <button className="btn-secondary" type="button" onClick={() => openResultFile(order)}>Open {order.resultFile.fileName}</button> : <span>No file attached</span>}</td></tr>)}</tbody></table></div> : <div className="empty-state"><h4>No completed laboratory results</h4><p>Completed lab and X-ray reports will appear here.</p></div>}</div></div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "20px", marginTop: "20px" }}>
            <div className="panel-card"><div className="panel-header"><div className="panel-title-group"><h3>Lab & X-ray Requests</h3><p>Select tests to send to Laboratory</p></div></div><div className="panel-body">{LAB_TEST_OPTIONS.map((test) => <label key={test} style={{ display: "block", marginBottom: "8px" }}><input type="checkbox" checked={selectedLabTests.includes(test)} onChange={(e) => setSelectedLabTests((current) => e.target.checked ? [...current, test] : current.filter((item) => item !== test))} /> <span style={{ marginLeft: "8px" }}>{test}</span></label>)}<textarea className="form-control" rows="3" placeholder="Additional lab/X-ray requests, one per line" value={labItems} onChange={(e) => setLabItems(e.target.value)} aria-label="Additional lab requests" /><button className="btn-primary" style={{ marginTop: "12px" }} type="button" onClick={() => createOrder("lab")}>Send to Laboratory</button></div></div>
            <div className="panel-card"><div className="panel-header"><div className="panel-title-group"><h3>Prescription</h3><p>Select medicines to send to Pharmacy</p></div></div><div className="panel-body">{MEDICINE_OPTIONS.map((medicine) => <label key={medicine} style={{ display: "block", marginBottom: "8px" }}><input type="checkbox" checked={selectedMedicines.includes(medicine)} onChange={(e) => setSelectedMedicines((current) => e.target.checked ? [...current, medicine] : current.filter((item) => item !== medicine))} /> <span style={{ marginLeft: "8px" }}>{medicine}</span></label>)}<textarea className="form-control" rows="3" placeholder="Additional dose/duration instructions, one per line" value={pharmacyItem} onChange={(e) => setPharmacyItem(e.target.value)} aria-label="Additional prescription instructions" /><button className="btn-primary" style={{ marginTop: "12px" }} type="button" onClick={() => createOrder("pharmacy")}>Send to Pharmacy</button></div></div>
          </div>
        </div>
      </div>}
      <SecureViewer
        doc={viewerDoc}
        isOpen={Boolean(viewerDoc)}
        onClose={closeViewer}
        userRole="doctor"
        doctorAddress={session.address}
        patientAddress={selectedPatient?.wallet || ""}
      />
    </div>;
  }

  if (module === "pharmacy") {
    return <div className="panel-card"><div className="panel-header"><div className="panel-title-group"><h3>Pharmacy Prescription Queue</h3><p>Prescriptions sent by this hospital's doctors</p></div><button className="btn-secondary" type="button" onClick={loadOrders}>Refresh</button></div><div className="data-table-wrapper"><table className="his-table"><thead><tr><th>ID</th><th>Patient</th><th>Medicines</th><th>Doctor</th><th>Status</th></tr></thead><tbody>{orders.map((order) => <tr key={order.id}><td><code>{order.id}</code></td><td>{order.patientName}</td><td>{order.items?.join(", ")}</td><td>{order.doctorName}</td><td><select className="select-filter" value={order.status} aria-label={`Status of ${order.id}`} onChange={(e) => updateOrder(order.id, { status: e.target.value })}>{PHARMACY_STATUSES.map((value) => <option key={value}>{value}</option>)}</select></td></tr>)}</tbody></table>{orders.length === 0 && <div className="empty-state"><h4>No prescriptions</h4></div>}</div></div>;
  }

  if (module === "lab") {
    return <div className="panel-card"><div className="panel-header"><div className="panel-title-group"><h3>Laboratory Workflow</h3><p>Blood tests and X-ray orders from this hospital's doctors. Result files are encrypted at rest.</p></div><button className="btn-secondary" type="button" onClick={loadOrders}>Refresh</button></div><div className="data-table-wrapper"><table className="his-table"><thead><tr><th>ID</th><th>Patient</th><th>Tests</th><th>Doctor</th><th>Status</th><th>Report</th><th>Result file</th><th>Action</th></tr></thead><tbody>{orders.map((order) => <tr key={order.id}>
      <td><code>{order.id}</code></td><td>{order.patientName}</td><td>{order.items?.join(", ")}</td><td>{order.doctorName}</td>
      <td><select className="select-filter" value={order.status} aria-label={`Status of ${order.id}`} onChange={(e) => updateOrder(order.id, { status: e.target.value, result: resultDrafts[order.id] ?? order.result ?? "" })}>{LAB_STATUSES.map((value) => <option key={value}>{value}</option>)}</select></td>
      <td><input className="form-control" style={{ minWidth: "180px" }} aria-label={`Report for ${order.id}`} maxLength={2000} value={resultDrafts[order.id] ?? order.result ?? ""} onChange={(e) => setResultDrafts((current) => ({ ...current, [order.id]: e.target.value }))} /></td>
      <td>{order.resultFile && <button className="btn-secondary" type="button" style={{ marginBottom: "6px" }} onClick={() => openResultFile(order)}>Open {order.resultFile.fileName}</button>}<input className="form-control" type="file" accept={RESULT_FILE_TYPES} aria-label={`Result file for ${order.id}`} onChange={(e) => setLabResultFiles((current) => ({ ...current, [order.id]: e.target.files?.[0] || null }))} />{labResultFiles[order.id] && <small>{labResultFiles[order.id].name}</small>}</td>
      <td><button className="btn-secondary" type="button" disabled={sendingLabResult === order.id || !labResultFiles[order.id]} onClick={() => uploadLabResult(order)}>{sendingLabResult === order.id ? "Sending…" : "Send Result"}</button></td>
    </tr>)}</tbody></table>{orders.length === 0 && <div className="empty-state"><h4>No lab orders</h4></div>}</div></div>;
  }

  return null;
}
