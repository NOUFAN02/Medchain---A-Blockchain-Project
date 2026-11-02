import { useEffect, useMemo, useState } from "react";
import { ethers } from "ethers";
import { CONTRACT_ADDRESS, CONTRACT_ABI, SEPOLIA_CHAIN_ID } from "./config";
import { isValidEthereumAddress, shortenAddress } from "./utils";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000";

const STORAGE_KEYS = {
  patients: "medchain_his_patients",
  appointments: "medchain_his_appointments",
  encounters: "medchain_his_encounters",
  labOrders: "medchain_his_lab_orders"
};

function readList(key, account) {
  try {
    const raw = localStorage.getItem(`${key}_${account?.toLowerCase() || "local"}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function writeList(key, account, value) {
  localStorage.setItem(`${key}_${account?.toLowerCase() || "local"}`, JSON.stringify(value));
}

const emptyPatient = { mrn: "", fullName: "", age: "", place: "", sex: "", phone: "", insurance: "", wallet: "", assignedDoctorName: "", assignedDoctorWallet: "" };
const emptyAppointment = { patientMrn: "", patientName: "", doctorWallet: "", date: "", time: "", reason: "", status: "Scheduled" };
const emptyEncounter = { patientMrn: "", patientName: "", doctorWallet: "", date: "", diagnosis: "", note: "", bridgeStatus: "Pending consent" };
const emptyLab = { patientMrn: "", patientName: "", test: "", priority: "Routine", status: "Ordered", result: "", orderedBy: "" };
const MEDICINE_OPTIONS = ["Paracetamol 500 mg", "Amoxicillin 500 mg", "Ibuprofen 400 mg", "Cetirizine 10 mg", "Metformin 500 mg", "Omeprazole 20 mg", "Salbutamol inhaler", "Vitamin D3 1000 IU"];
const LAB_TEST_OPTIONS = ["Complete Blood Count (CBC)", "Blood glucose - fasting", "X-ray chest", "Liver function test", "Kidney function test", "Thyroid profile", "ECG", "Ultrasound abdomen"];

export default function HMSModules({ module, account, doctors, connections, setStatus, onAddDoctor, onPatientRegistered }) {
  const [patients, setPatients] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [encounters, setEncounters] = useState([]);
  const [labOrders, setLabOrders] = useState([]);
  const [patientForm, setPatientForm] = useState(emptyPatient);
  const [appointmentForm, setAppointmentForm] = useState(emptyAppointment);
  const [encounterForm, setEncounterForm] = useState(emptyEncounter);
  const [labForm, setLabForm] = useState(emptyLab);
  const [doctorLogin, setDoctorLogin] = useState({ username: "", password: "" });
  const [doctorSession, setDoctorSession] = useState(null);
  const [apiPatients, setApiPatients] = useState([]);
  const [apiOrders, setApiOrders] = useState([]);
  const [doctorPatient, setDoctorPatient] = useState("");
  const [pharmacyItem, setPharmacyItem] = useState("");
  const [labItems, setLabItems] = useState("");
  const [accessibleRecords, setAccessibleRecords] = useState([]);
  const [selectedMedicines, setSelectedMedicines] = useState([]);
  const [selectedLabTests, setSelectedLabTests] = useState([]);
  const [loadingPatientRecords, setLoadingPatientRecords] = useState(false);
  const [recordViewerUrl, setRecordViewerUrl] = useState("");
  const [labResultFiles, setLabResultFiles] = useState({});
  const [sendingLabResult, setSendingLabResult] = useState("");

  useEffect(() => {
    setPatients(readList(STORAGE_KEYS.patients, account));
    setAppointments(readList(STORAGE_KEYS.appointments, account));
    setEncounters(readList(STORAGE_KEYS.encounters, account));
    setLabOrders(readList(STORAGE_KEYS.labOrders, account));
  }, [account]);

  useEffect(() => {
    if (module === "lab" || module === "pharmacy") {
      const type = module === "lab" ? "lab" : "pharmacy";
      fetch(`${API_URL}/api/hms/orders?type=${type}`)
        .then((response) => response.json())
        .then((orders) => setApiOrders(Array.isArray(orders) ? orders : []))
        .catch(() => setApiOrders([]));
    }
  }, [module]);

  const approvedConnections = useMemo(
    () => connections.filter((item) => item.isApproved),
    [connections]
  );

  function updatePatient(key, value) { setPatientForm((current) => ({ ...current, [key]: value })); }
  function updateAppointment(key, value) { setAppointmentForm((current) => ({ ...current, [key]: value })); }
  function updateEncounter(key, value) { setEncounterForm((current) => ({ ...current, [key]: value })); }
  function updateLab(key, value) { setLabForm((current) => ({ ...current, [key]: value })); }

  async function loginDoctor(event) {
    event.preventDefault();
    try {
      const response = await fetch(`${API_URL}/api/hms/doctor-login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(doctorLogin) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Doctor login failed.");
      if (!window.ethereum) throw new Error("MetaMask is required to open the doctor workspace.");
      try {
        await window.ethereum.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
      } catch (walletError) {
        if (walletError.code === 4001) throw new Error("MetaMask account selection was canceled. Select the linked doctor wallet and try again.");
        throw walletError;
      }
      const accounts = await window.ethereum.request({ method: "eth_accounts" });
      const selected = accounts?.[0]?.toLowerCase();
      if (!selected) throw new Error("No MetaMask account is connected. Select the doctor wallet and try again.");
      if (selected !== data.wallet.toLowerCase()) {
        setDoctorSession(null);
        sessionStorage.removeItem("medchain_doctor_session");
        throw new Error(`Wallet mismatch: MetaMask is using ${selected}. Sign in requires the linked wallet ${data.wallet.toLowerCase()} for Dr. ${data.name}. Switch the account in MetaMask.`);
      }
      setDoctorSession(data);
      sessionStorage.setItem("medchain_doctor_session", JSON.stringify(data));
      await loadDoctorWorkspace(data);
      setStatus({ type: "success", msg: `Signed in as Dr. ${data.name}. Linked wallet connected.` });
    } catch (error) {
      setStatus({ type: "error", msg: error.message });
    }
  }

  async function loadDoctorWorkspace(session) {
    const [patientsResponse, ordersResponse] = await Promise.all([
      fetch(`${API_URL}/api/hms/patients?doctorWallet=${encodeURIComponent(session.wallet)}`),
      fetch(`${API_URL}/api/hms/orders?type=lab&patientAddress=`)
    ]);
    const allPatients = await patientsResponse.json();
    const allOrders = await ordersResponse.json();
    setApiPatients(Array.isArray(allPatients) ? allPatients.filter((patient) => Boolean(patient.approved)) : []);
    setApiOrders(Array.isArray(allOrders) ? allOrders : []);
  }

  async function selectDoctorPatient(patientWallet) {
    setDoctorPatient(patientWallet);
    setSelectedMedicines([]);
    setSelectedLabTests([]);
    setAccessibleRecords([]);
    if (!patientWallet || !doctorSession?.wallet || !CONTRACT_ADDRESS || !window.ethereum) return;
    setLoadingPatientRecords(true);
    try {
      const provider = new ethers.BrowserProvider(window.ethereum);
      const contract = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, provider);
      const cids = [];
      const patientCid = await contract.recordCID(patientWallet);
      if (patientCid) cids.push({ cid: patientCid, label: "Patient health record" });
      const resultCount = Number(await contract.getResultCount(patientWallet));
      for (let index = 0; index < resultCount; index += 1) {
        const result = await contract.getResult(patientWallet, index);
        if (!cids.some((item) => item.cid === result[0])) cids.push({ cid: result[0], label: result[1] || "Shared record" });
      }
      const records = [];
      for (const item of cids) {
        const allowed = await contract.checkRecordAccess(patientWallet, doctorSession.wallet, item.cid);
        if (allowed) records.push(item);
      }
      setAccessibleRecords(records);
      if (records.length === 0) setStatus({ type: "info", msg: "No active patient record grants are available for this doctor." });
    } catch (error) {
      setAccessibleRecords([]);
      setStatus({ type: "error", msg: `Could not load patient record grants: ${error.reason || error.shortMessage || error.message}` });
    } finally {
      setLoadingPatientRecords(false);
    }
  }

  async function createPrescription() {
    const patient = apiPatients.find((item) => item.wallet?.toLowerCase() === doctorPatient.toLowerCase());
    const items = selectedMedicines.length ? selectedMedicines : pharmacyItem.split("\n").filter(Boolean);
    if (!patient || !items.length) { setStatus({ type: "error", msg: "Select an approved patient and at least one medicine." }); return; }
    const response = await fetch(`${API_URL}/api/hms/orders`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "pharmacy", patientAddress: patient.wallet, patientMrn: patient.mrn, patientName: patient.fullName, doctorWallet: doctorSession.wallet, doctorName: doctorSession.name, items }) });
    const data = await response.json();
    if (!response.ok) { setStatus({ type: "error", msg: data.error || "Prescription could not be sent." }); return; }
    await fetch(`${API_URL}/api/hms/patient-copies`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ patientAddress: patient.wallet, title: `Prescription ${data.id}`, details: data.items.join(", "), source: "pharmacy", sourceId: data.id, doctorWallet: doctorSession.wallet, doctorName: doctorSession.name }) });
    setPharmacyItem("");
    setSelectedMedicines([]);
    setStatus({ type: "success", msg: `Prescription ${data.id} sent to pharmacy and patient approval queue.` });
  }

  async function createLabRequest() {
    const patient = apiPatients.find((item) => item.wallet?.toLowerCase() === doctorPatient.toLowerCase());
    const items = selectedLabTests.length ? selectedLabTests : labItems.split("\n").filter(Boolean);
    if (!patient || !items.length) { setStatus({ type: "error", msg: "Select an approved patient and at least one lab or X-ray test." }); return; }
    const response = await fetch(`${API_URL}/api/hms/orders`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "lab", patientAddress: patient.wallet, patientMrn: patient.mrn, patientName: patient.fullName, doctorWallet: doctorSession.wallet, doctorName: doctorSession.name, items }) });
    const data = await response.json();
    if (!response.ok) { setStatus({ type: "error", msg: data.error || "Lab request could not be sent." }); return; }
    setLabItems("");
    setSelectedLabTests([]);
    setStatus({ type: "success", msg: `Lab order ${data.id} sent to the laboratory. Its completed report will be sent to the doctor and patient approval queue.` });
  }

  async function registerPatient(event) {
    event.preventDefault();
    if (!patientForm.fullName.trim() || !patientForm.age.trim() || !patientForm.place.trim() || !patientForm.phone.trim() || !patientForm.wallet) {
      setStatus({ type: "error", msg: "Name, age, place, phone, and patient wallet are required." });
      return;
    }
    if (!isValidEthereumAddress(patientForm.wallet)) {
      setStatus({ type: "error", msg: "Enter a valid patient Ethereum wallet address." });
      return;
    }
    const mrn = patientForm.mrn.trim() || `MRN-${Date.now().toString().slice(-8)}`;
    if (patients.some((patient) => patient.mrn.toLowerCase() === mrn.toLowerCase())) {
      setStatus({ type: "error", msg: "A patient with this medical record number already exists." });
      return;
    }
    const item = { ...patientForm, mrn, wallet: patientForm.wallet.trim(), hospitalAddress: account?.toLowerCase(), createdAt: new Date().toISOString() };
    try {
      const response = await fetch(`${API_URL}/api/hms/patients`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(item) });
      const apiData = await response.json();
      if (!response.ok) throw new Error(apiData.error || "Could not save patient registration.");
      const updated = [item, ...patients];
      setPatients(updated);
      writeList(STORAGE_KEYS.patients, account, updated);
      setPatientForm(emptyPatient);
      if (onPatientRegistered) await onPatientRegistered(apiData || item);
      setStatus({ type: "success", msg: `Patient ${item.fullName} registered. Open Patient Connections and click Connect to send the request.` });
    } catch (error) {
      const message = error instanceof TypeError || /fetch/i.test(error.message || "")
        ? `HMS server is unavailable at ${API_URL}. Start the MedChain shared server and try again.`
        : error.message;
      setStatus({ type: "error", msg: message });
    }
  }

  function bookAppointment(event) {
    event.preventDefault();
    if (!appointmentForm.patientName.trim() || !appointmentForm.doctorWallet || !appointmentForm.date || !appointmentForm.time) {
      setStatus({ type: "error", msg: "Select a patient, doctor, date, and time for the appointment." });
      return;
    }
    const item = { ...appointmentForm, id: `APT-${Date.now().toString().slice(-8)}`, createdAt: new Date().toISOString() };
    const updated = [item, ...appointments];
    setAppointments(updated);
    writeList(STORAGE_KEYS.appointments, account, updated);
    setAppointmentForm(emptyAppointment);
    setStatus({ type: "success", msg: "Appointment scheduled." });
  }

  function saveEncounter(event) {
    event.preventDefault();
    if (!encounterForm.patientName.trim() || !encounterForm.date || !encounterForm.note.trim()) {
      setStatus({ type: "error", msg: "Patient, encounter date, and clinical note are required." });
      return;
    }
    const patient = patients.find((item) => item.fullName === encounterForm.patientName);
    const approved = patient?.wallet && approvedConnections.some((item) => item.address.toLowerCase() === patient.wallet.toLowerCase());
    const item = {
      ...encounterForm,
      id: `ENC-${Date.now().toString().slice(-8)}`,
      bridgeStatus: approved ? "Consent approved" : "Pending consent",
      patientMrn: patient?.mrn || encounterForm.patientMrn,
      createdAt: new Date().toISOString()
    };
    const updated = [item, ...encounters];
    setEncounters(updated);
    writeList(STORAGE_KEYS.encounters, account, updated);
    setEncounterForm(emptyEncounter);
    setStatus({ type: approved ? "success" : "info", msg: approved ? "Clinical encounter saved and ready for consent-authorized sharing." : "Clinical encounter saved locally; patient MedChain consent is pending." });
  }

  function createLabOrder(event) {
    event.preventDefault();
    if (!labForm.patientName.trim() || !labForm.test.trim()) {
      setStatus({ type: "error", msg: "Patient and test name are required." });
      return;
    }
    const patient = patients.find((item) => item.fullName === labForm.patientName);
    const item = { ...labForm, id: `LAB-${Date.now().toString().slice(-8)}`, patientMrn: patient?.mrn || labForm.patientMrn, createdAt: new Date().toISOString() };
    const updated = [item, ...labOrders];
    setLabOrders(updated);
    writeList(STORAGE_KEYS.labOrders, account, updated);
    setLabForm(emptyLab);
    setStatus({ type: "success", msg: `Lab order ${item.id} created.` });
  }

  function updateLabOrder(id, key, value) {
    const updated = labOrders.map((order) => order.id === id ? { ...order, [key]: value } : order);
    setLabOrders(updated);
    writeList(STORAGE_KEYS.labOrders, account, updated);
  }

  async function uploadLabResult(orderId, body) {
    const selectedFile = labResultFiles[orderId];
    if (!selectedFile) {
      setStatus({ type: "error", msg: "Attach an image, PDF, or DICOM result file before sending the lab result." });
      return;
    }
    setSendingLabResult(orderId);
    try {
      const uploadResponse = await fetch(`${API_URL}/api/hms/orders/${encodeURIComponent(orderId)}/result-file`, {
        method: "POST",
        headers: { "Content-Type": selectedFile.type || "application/octet-stream", "X-File-Name": encodeURIComponent(selectedFile.name) },
        body: selectedFile
      });
      const resultFile = await uploadResponse.json();
      if (!uploadResponse.ok) throw new Error(resultFile.error || "Lab result file upload failed.");
      await updateApiOrder(orderId, { ...body, resultFile }, `Laboratory result ${orderId}`);
      setLabResultFiles((current) => { const next = { ...current }; delete next[orderId]; return next; });
      setStatus({ type: "success", msg: `Result file ${selectedFile.name} sent to the doctor. A patient approval copy was created.` });
    } catch (error) {
      setStatus({ type: "error", msg: error.message || "The laboratory result could not be sent." });
    } finally {
      setSendingLabResult("");
    }
  }

  async function updateApiOrder(orderId, body, copyApprovalTitle) {
    const response = await fetch(`${API_URL}/api/hms/orders/${orderId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const updated = await response.json();
    if (!response.ok) { setStatus({ type: "error", msg: updated.error || "Could not update order." }); return; }
    setApiOrders((current) => current.map((order) => order.id === orderId ? updated : order));
    setStatus({ type: "success", msg: `${orderId} updated.${body.status === "Completed" ? " The result was sent to the doctor and a copy was queued for patient approval." : ""}` });
  }

  function setPatientForClinical(formSetter, value) {
    const patient = patients.find((item) => item.fullName === value);
    formSetter((current) => ({ ...current, patientName: value, patientMrn: patient?.mrn || "" }));
  }

  if (module === "registration") {
    return <div className="panel-card">
      <div className="panel-header"><div className="panel-title-group"><h3>Patient Registration</h3><p>Reception intake and MedChain wallet linkage</p></div>{onAddDoctor && <button className="btn-secondary" type="button" onClick={onAddDoctor}>+ Add Doctor</button>}</div>
      <div className="panel-body">
        <form onSubmit={registerPatient} className="form-grid">
          <div className="form-group"><label className="form-label">Patient name <span className="req">*</span></label><input className="form-control" value={patientForm.fullName} onChange={(e) => updatePatient("fullName", e.target.value)} required /></div>
          <div className="form-group"><label className="form-label">Medical record number</label><input className="form-control" placeholder="Auto-generated if blank" value={patientForm.mrn} onChange={(e) => updatePatient("mrn", e.target.value)} /></div>
          <div className="form-group"><label className="form-label">Age <span className="req">*</span></label><input className="form-control" type="number" min="0" max="150" value={patientForm.age} onChange={(e) => updatePatient("age", e.target.value)} required /></div>
          <div className="form-group"><label className="form-label">Place / address <span className="req">*</span></label><input className="form-control" value={patientForm.place} onChange={(e) => updatePatient("place", e.target.value)} required /></div>
          <div className="form-group"><label className="form-label">Phone number <span className="req">*</span></label><input className="form-control" value={patientForm.phone} onChange={(e) => updatePatient("phone", e.target.value)} required /></div>
          <div className="form-group"><label className="form-label">Sex</label><select className="form-control" value={patientForm.sex} onChange={(e) => updatePatient("sex", e.target.value)}><option value="">Select</option><option>Female</option><option>Male</option><option>Intersex</option><option>Prefer not to say</option></select></div>
          <div className="form-group"><label className="form-label">Insurance / payer</label><input className="form-control" value={patientForm.insurance} onChange={(e) => updatePatient("insurance", e.target.value)} /></div>
          <div className="form-group"><label className="form-label">MedChain wallet <span className="req">*</span></label><input className={`form-control ${patientForm.wallet ? (isValidEthereumAddress(patientForm.wallet) ? "is-valid" : "is-invalid") : ""}`} placeholder="0x..." value={patientForm.wallet} onChange={(e) => updatePatient("wallet", e.target.value.trim())} required /></div>
          <div className="form-group form-grid-full"><button className="btn-primary" type="submit">Register Patient</button></div>
        </form>
      </div>
      <div className="panel-header" style={{ borderTop: "1px solid var(--border-subtle)" }}><div className="panel-title-group"><h3>Registered Patients ({patients.length})</h3><p>Hospital-side registration records</p></div></div>
      <div className="data-table-wrapper">{patients.length ? <table className="his-table"><thead><tr><th>MRN</th><th>Patient</th><th>Age</th><th>Place</th><th>Doctor</th><th>Wallet</th><th>Phone</th></tr></thead><tbody>{patients.map((patient) => <tr key={patient.mrn}><td><code>{patient.mrn}</code></td><td>{patient.fullName}</td><td>{patient.age}</td><td>{patient.place}</td><td>{patient.assignedDoctorName || "—"}</td><td>{patient.wallet ? shortenAddress(patient.wallet) : "Not linked"}</td><td>{patient.phone || "—"}</td></tr>)}</tbody></table> : <div className="empty-state"><h4>No patients registered</h4><p>Use the reception form above to create a local patient record.</p></div>}</div>
    </div>;
  }

  if (module === "appointments") {
    return <div className="panel-card"><div className="panel-header"><div className="panel-title-group"><h3>Appointment Scheduling</h3><p>Book a patient with an on-chain registered physician</p></div></div><div className="panel-body"><form onSubmit={bookAppointment} className="form-grid">
      <div className="form-group"><label className="form-label">Patient</label><select className="form-control" value={appointmentForm.patientName} onChange={(e) => { const patient = patients.find((item) => item.fullName === e.target.value); setPatientForClinical(setAppointmentForm, e.target.value); updateAppointment("patientMrn", patient?.mrn || ""); }}><option value="">Select patient</option>{patients.map((patient) => <option key={patient.mrn} value={patient.fullName}>{patient.fullName} ({patient.mrn})</option>)}</select></div>
      <div className="form-group"><label className="form-label">Doctor</label><select className="form-control" value={appointmentForm.doctorWallet} onChange={(e) => updateAppointment("doctorWallet", e.target.value)}><option value="">Select doctor</option>{doctors.map((doctor, index) => <option key={`${doctor.wallet}-${index}`} value={doctor.wallet}>{doctor.name} — {doctor.specialty}</option>)}</select></div>
      <div className="form-group"><label className="form-label">Date</label><input className="form-control" type="date" value={appointmentForm.date} onChange={(e) => updateAppointment("date", e.target.value)} /></div>
      <div className="form-group"><label className="form-label">Time</label><input className="form-control" type="time" value={appointmentForm.time} onChange={(e) => updateAppointment("time", e.target.value)} /></div>
      <div className="form-group form-grid-full"><label className="form-label">Reason / service</label><input className="form-control" value={appointmentForm.reason} onChange={(e) => updateAppointment("reason", e.target.value)} /></div>
      <div className="form-group form-grid-full"><button className="btn-primary" type="submit">Schedule Appointment</button></div>
    </form></div><div className="panel-header" style={{ borderTop: "1px solid var(--border-subtle)" }}><div className="panel-title-group"><h3>Appointments ({appointments.length})</h3></div></div><div className="data-table-wrapper">{appointments.length ? <table className="his-table"><thead><tr><th>ID</th><th>Patient</th><th>Doctor</th><th>Date & Time</th><th>Status</th></tr></thead><tbody>{appointments.map((item) => { const doctor = doctors.find((entry) => entry.wallet?.toLowerCase() === item.doctorWallet?.toLowerCase()); return <tr key={item.id}><td><code>{item.id}</code></td><td>{item.patientName}</td><td>{doctor?.name || shortenAddress(item.doctorWallet)}</td><td>{item.date} {item.time}</td><td><span className="status-pill-active">{item.status}</span></td></tr>; })}</tbody></table> : <div className="empty-state"><h4>No appointments scheduled</h4></div>}</div></div>;
  }

  if (module === "encounters") {
    return <div className="panel-card"><div className="panel-header"><div className="panel-title-group"><h3>Clinical Encounter (EMR Lite)</h3><p>Clinical note metadata with patient-authorized MedChain sharing state</p></div></div><div className="panel-body"><form onSubmit={saveEncounter} className="form-grid">
      <div className="form-group"><label className="form-label">Patient</label><select className="form-control" value={encounterForm.patientName} onChange={(e) => setPatientForClinical(setEncounterForm, e.target.value)}><option value="">Select patient</option>{patients.map((patient) => <option key={patient.mrn} value={patient.fullName}>{patient.fullName} ({patient.mrn})</option>)}</select></div>
      <div className="form-group"><label className="form-label">Encounter date</label><input className="form-control" type="date" value={encounterForm.date} onChange={(e) => updateEncounter("date", e.target.value)} /></div>
      <div className="form-group form-grid-full"><label className="form-label">Diagnosis / summary</label><input className="form-control" value={encounterForm.diagnosis} onChange={(e) => updateEncounter("diagnosis", e.target.value)} /></div>
      <div className="form-group form-grid-full"><label className="form-label">Clinical note</label><textarea className="form-control" rows="5" value={encounterForm.note} onChange={(e) => updateEncounter("note", e.target.value)} /></div>
      <div className="form-group form-grid-full"><button className="btn-primary" type="submit">Save Clinical Encounter</button></div>
    </form></div><div className="panel-header" style={{ borderTop: "1px solid var(--border-subtle)" }}><div className="panel-title-group"><h3>Encounter Records ({encounters.length})</h3><p>{approvedConnections.length} approved patient connection(s)</p></div></div><div className="data-table-wrapper">{encounters.length ? <table className="his-table"><thead><tr><th>ID</th><th>Patient</th><th>Date</th><th>Diagnosis</th><th>MedChain Bridge</th></tr></thead><tbody>{encounters.map((item) => <tr key={item.id}><td><code>{item.id}</code></td><td>{item.patientName}</td><td>{item.date}</td><td>{item.diagnosis || "—"}</td><td><span className={`status-pill-${item.bridgeStatus === "Consent approved" ? "active" : "pending"}`}>{item.bridgeStatus}</span></td></tr>)}</tbody></table> : <div className="empty-state"><h4>No clinical encounters</h4></div>}</div></div>;
  }

  if (module === "doctor-workspace") {
    if (!doctorSession) {
      return <div className="panel-card"><div className="panel-header"><div className="panel-title-group"><h3>Doctor Login</h3><p>Sign in with the username and password created by hospital administration</p></div></div><div className="panel-body"><form onSubmit={loginDoctor} className="form-grid"><div className="form-group"><label className="form-label">Username</label><input className="form-control" value={doctorLogin.username} onChange={(e) => setDoctorLogin((current) => ({ ...current, username: e.target.value }))} required /></div><div className="form-group"><label className="form-label">Password</label><input className="form-control" type="password" value={doctorLogin.password} onChange={(e) => setDoctorLogin((current) => ({ ...current, password: e.target.value }))} required /></div><div className="form-group form-grid-full"><button className="btn-primary" type="submit">Open Doctor Dashboard</button></div></form></div></div>;
    }
    const selectedPatient = apiPatients.find((patient) => patient.wallet?.toLowerCase() === doctorPatient.toLowerCase());
    const patientLabResults = selectedPatient ? apiOrders.filter((order) => order.type === "lab" && order.patientAddress?.toLowerCase() === selectedPatient.wallet?.toLowerCase() && order.status === "Completed") : [];
    return <div className="panel-card">
      <div className="panel-header"><div className="panel-title-group"><h3>Doctor Dashboard — Dr. {doctorSession.name}</h3><p>Patients assigned to this linked wallet: {doctorSession.wallet}</p></div><button className="btn-secondary" onClick={() => { setDoctorSession(null); sessionStorage.removeItem("medchain_doctor_session"); }}>Sign out</button></div>
      <div className="panel-body">
        <div className="panel-header"><div className="panel-title-group"><h3>Assigned Patients ({apiPatients.length})</h3><p>Click a patient to open their consultation workspace</p></div></div>
        <div className="data-table-wrapper"><table className="his-table"><thead><tr><th>MRN</th><th>Name</th><th>Age</th><th>Place</th><th>Phone</th><th>Wallet</th></tr></thead><tbody>{apiPatients.map((patient) => <tr key={patient.mrn} style={{ cursor: "pointer", background: doctorPatient?.toLowerCase() === patient.wallet?.toLowerCase() ? "#eaf6f5" : undefined }} onClick={() => selectDoctorPatient(patient.wallet)}><td><code>{patient.mrn}</code></td><td><strong>{patient.fullName}</strong></td><td>{patient.age}</td><td>{patient.place}</td><td>{patient.phone}</td><td>{shortenAddress(patient.wallet)}</td></tr>)}</tbody></table></div>
        {selectedPatient && <>
          <div className="panel-card" style={{ marginTop: "20px" }}><div className="panel-header"><div className="panel-title-group"><h3>Patient Workspace — {selectedPatient.fullName}</h3><p>{selectedPatient.mrn} • Age {selectedPatient.age} • {selectedPatient.place} • {selectedPatient.phone}</p></div></div>
            <div className="panel-body">
              <div className="panel-card"><div className="panel-header"><div className="panel-title-group"><h3>Patient-authorized records</h3><p>Records shared with Dr. {doctorSession.name}</p></div></div><div className="panel-body">{loadingPatientRecords ? <p>Loading active record grants…</p> : accessibleRecords.length ? <div className="data-table-wrapper"><table className="his-table"><thead><tr><th>Record</th><th>IPFS CID</th><th>Access</th><th>Action</th></tr></thead><tbody>{accessibleRecords.map((record) => <tr key={record.cid}><td>{record.label}</td><td><code>{record.cid}</code></td><td><span className="status-pill-active">Active grant</span></td><td><button className="btn-primary" type="button" onClick={() => { const patientPortalUrl = import.meta.env.VITE_PATIENT_PORTAL_URL || "http://localhost:5174"; setRecordViewerUrl(`${patientPortalUrl}/?role=doctor&patient=${encodeURIComponent(selectedPatient.wallet)}&cid=${encodeURIComponent(record.cid)}&secureRecord=1#consultation`); }}>Open secure record</button></td></tr>)}</tbody></table></div> : <div className="empty-state"><h4>No active records shared</h4><p>The patient has not granted this doctor access to any uploaded records.</p></div>}</div></div>
              <div className="panel-card" style={{ marginTop: "20px" }}><div className="panel-header"><div className="panel-title-group"><h3>Laboratory & X-ray Results</h3><p>Completed reports returned for this patient</p></div></div><div className="panel-body">{patientLabResults.length ? <div className="data-table-wrapper"><table className="his-table"><thead><tr><th>Order</th><th>Tests</th><th>Result</th><th>Result file</th><th>Status</th></tr></thead><tbody>{patientLabResults.map((order) => <tr key={order.id}><td><code>{order.id}</code></td><td>{order.items?.join(", ")}</td><td><strong>{order.result || "Completed"}</strong></td><td>{order.resultFile?.url ? <a className="btn-secondary" href={`${API_URL}${order.resultFile.url}`} target="_blank" rel="noreferrer">Open {order.resultFile.fileName}</a> : <span>No file attached</span>}</td><td><span className="status-pill-active">Completed</span></td></tr>)}</tbody></table></div> : <div className="empty-state"><h4>No completed laboratory results</h4><p>Completed lab and X-ray reports will appear here.</p></div>}</div></div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "20px", marginTop: "20px" }}>
                <div className="panel-card"><div className="panel-header"><div className="panel-title-group"><h3>Lab & X-ray Requests</h3><p>Select tests to send to Laboratory</p></div></div><div className="panel-body">{LAB_TEST_OPTIONS.map((test) => <label key={test} style={{ display: "block", marginBottom: "8px" }}><input type="checkbox" checked={selectedLabTests.includes(test)} onChange={(e) => setSelectedLabTests((current) => e.target.checked ? [...current, test] : current.filter((item) => item !== test))} /> <span style={{ marginLeft: "8px" }}>{test}</span></label>)}<textarea className="form-control" rows="3" placeholder="Additional lab/X-ray requests" value={labItems} onChange={(e) => setLabItems(e.target.value)} /><button className="btn-primary" style={{ marginTop: "12px" }} onClick={createLabRequest}>Send to Laboratory</button></div></div>
                <div className="panel-card"><div className="panel-header"><div className="panel-title-group"><h3>Prescription</h3><p>Select medicines to send to Pharmacy</p></div></div><div className="panel-body">{MEDICINE_OPTIONS.map((medicine) => <label key={medicine} style={{ display: "block", marginBottom: "8px" }}><input type="checkbox" checked={selectedMedicines.includes(medicine)} onChange={(e) => setSelectedMedicines((current) => e.target.checked ? [...current, medicine] : current.filter((item) => item !== medicine))} /> <span style={{ marginLeft: "8px" }}>{medicine}</span></label>)}<textarea className="form-control" rows="3" placeholder="Additional dose/duration instructions" value={pharmacyItem} onChange={(e) => setPharmacyItem(e.target.value)} /><button className="btn-primary" style={{ marginTop: "12px" }} onClick={createPrescription}>Send to Pharmacy</button></div></div>
              </div>
            </div>
          </div>
        </>}
      </div>
      {recordViewerUrl && <div className="record-viewer-overlay" role="dialog" aria-modal="true"><div className="record-viewer-modal"><div className="record-viewer-header"><div><strong>Secure Patient Record Viewer</strong><span>Record access verified by MedChain contract</span></div><button className="btn-secondary" type="button" onClick={() => setRecordViewerUrl("")}>Close</button></div><iframe title="Secure patient record" className="record-viewer-frame" src={recordViewerUrl} /></div></div>}
    </div>;
  }

  if (module === "pharmacy") {
    return <div className="panel-card"><div className="panel-header"><div className="panel-title-group"><h3>Pharmacy Prescription Queue</h3><p>Prescriptions sent by doctors</p></div></div><div className="data-table-wrapper"><table className="his-table"><thead><tr><th>ID</th><th>Patient</th><th>Medicines</th><th>Doctor</th><th>Status</th><th>Action</th></tr></thead><tbody>{apiOrders.map((order) => <tr key={order.id}><td><code>{order.id}</code></td><td>{order.patientName}</td><td>{order.items?.join(", ")}</td><td>{order.doctorName}</td><td>{order.status}</td><td><select className="select-filter" value={order.status} onChange={(e) => updateApiOrder(order.id, { status: e.target.value }, `Pharmacy copy ${order.id}`)}><option>Sent</option><option>Dispensing</option><option>Completed</option></select></td></tr>)}</tbody></table>{apiOrders.length === 0 && <div className="empty-state"><h4>No prescriptions</h4></div>}</div></div>;
  }

  if (module === "lab") {
    return <div className="panel-card"><div className="panel-header"><div className="panel-title-group"><h3>Laboratory Workflow</h3><p>Blood tests and X-ray orders from doctors</p></div></div><div className="data-table-wrapper"><table className="his-table"><thead><tr><th>ID</th><th>Patient</th><th>Tests</th><th>Doctor</th><th>Status</th><th>Report</th><th>Result file</th><th>Action</th></tr></thead><tbody>{apiOrders.map((order) => <tr key={order.id}><td><code>{order.id}</code></td><td>{order.patientName}</td><td>{order.items?.join(", ")}</td><td>{order.doctorName}</td><td><select className="select-filter" value={order.status} onChange={(e) => updateApiOrder(order.id, { status: e.target.value, result: order.result || "" }, `Laboratory result ${order.id}`)}><option>Sent</option><option>Sample Collected</option><option>In Analysis</option><option>Completed</option></select></td><td><input className="form-control" style={{ minWidth: "180px" }} value={order.result || ""} onChange={(e) => setApiOrders((current) => current.map((item) => item.id === order.id ? { ...item, result: e.target.value } : item))} /></td><td><input className="form-control" type="file" accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,.dcm,application/dicom" onChange={(e) => setLabResultFiles((current) => ({ ...current, [order.id]: e.target.files?.[0] || null }))} />{labResultFiles[order.id] && <small>{labResultFiles[order.id].name}</small>}</td><td><button className="btn-secondary" disabled={sendingLabResult === order.id || !labResultFiles[order.id]} onClick={() => uploadLabResult(order.id, { status: "Completed", result: order.result || "Pending result" })}>{sendingLabResult === order.id ? "Sending…" : "Send Result"}</button></td></tr>)}</tbody></table>{apiOrders.length === 0 && <div className="empty-state"><h4>No lab orders</h4></div>}</div></div>;
  }

  return <div className="panel-card"><div className="panel-header"><div className="panel-title-group"><h3>Laboratory Workflow</h3><p>Order → sample processing → result status</p></div></div><div className="panel-body"><form onSubmit={createLabOrder} className="form-grid">
    <div className="form-group"><label className="form-label">Patient</label><select className="form-control" value={labForm.patientName} onChange={(e) => setPatientForClinical(setLabForm, e.target.value)}><option value="">Select patient</option>{patients.map((patient) => <option key={patient.mrn} value={patient.fullName}>{patient.fullName} ({patient.mrn})</option>)}</select></div>
    <div className="form-group"><label className="form-label">Priority</label><select className="form-control" value={labForm.priority} onChange={(e) => updateLab("priority", e.target.value)}><option>Routine</option><option>Urgent</option><option>STAT</option></select></div>
    <div className="form-group form-grid-full"><label className="form-label">Test / panel</label><input className="form-control" placeholder="e.g. Complete Blood Count" value={labForm.test} onChange={(e) => updateLab("test", e.target.value)} /></div>
    <div className="form-group form-grid-full"><button className="btn-primary" type="submit">Create Lab Order</button></div>
  </form></div><div className="panel-header" style={{ borderTop: "1px solid var(--border-subtle)" }}><div className="panel-title-group"><h3>Lab Orders ({labOrders.length})</h3></div></div><div className="data-table-wrapper">{labOrders.length ? <table className="his-table"><thead><tr><th>ID</th><th>Patient</th><th>Test</th><th>Priority</th><th>Status</th><th>Result</th></tr></thead><tbody>{labOrders.map((order) => <tr key={order.id}><td><code>{order.id}</code></td><td>{order.patientName}</td><td>{order.test}</td><td>{order.priority}</td><td><select className="select-filter" value={order.status} onChange={(e) => updateLabOrder(order.id, "status", e.target.value)}><option>Ordered</option><option>Sample Collected</option><option>In Analysis</option><option>Completed</option></select></td><td><input className="form-control" style={{ minWidth: "180px" }} value={order.result} placeholder="Enter result" onChange={(e) => updateLabOrder(order.id, "result", e.target.value)} /></td></tr>)}</tbody></table> : <div className="empty-state"><h4>No lab orders</h4></div>}</div></div>;
}
