import { useState, useEffect, useMemo, useCallback } from "react";
import { CONTRACT_ADDRESS, SEPOLIA_CHAIN_ID } from "../config";
import { api, logout } from "../platform/session";
import { friendlyWalletError, getMedChainContract, switchToSepolia } from "../platform/wallet";
import HMSModules from "./HMSModules";
import {
  POPULAR_SPECIALTIES,
  shortenAddress,
  isValidEthereumAddress,
  getExplorerUrl,
  getInitials,
  getSpecialtyColor
} from "./utils";
import "./index.css";
import "./HospitalApp.css";

// SVG Icons
const Icons = {
  Hospital: () => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 21h18"/>
      <path d="M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16"/>
      <path d="M9 21v-4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v4"/>
      <path d="M10 9h4"/>
      <path d="M12 7v4"/>
    </svg>
  ),
  Overview: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="9" rx="1"/>
      <rect x="14" y="3" width="7" height="5" rx="1"/>
      <rect x="14" y="12" width="7" height="9" rx="1"/>
      <rect x="3" y="16" width="7" height="5" rx="1"/>
    </svg>
  ),
  Doctor: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/>
      <circle cx="9" cy="7" r="4"/>
      <line x1="19" y1="8" x2="19" y2="14"/>
      <line x1="22" y1="11" x2="16" y2="11"/>
    </svg>
  ),
  Patients: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
    </svg>
  ),
  Settings: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>
      <circle cx="12" cy="12" r="3"/>
    </svg>
  ),
  Copy: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
    </svg>
  ),
  Check: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12"/>
    </svg>
  ),
  ExternalLink: () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
      <polyline points="15 3 21 3 21 9"/>
      <line x1="10" y1="14" x2="21" y2="3"/>
    </svg>
  ),
  Refresh: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="23 4 23 10 17 10"/>
      <polyline points="1 20 1 14 7 14"/>
      <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
    </svg>
  ),
  Plus: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="5" x2="12" y2="19"/>
      <line x1="5" y1="12" x2="19" y2="12"/>
    </svg>
  ),
  Search: () => (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8"/>
      <line x1="21" y1="21" x2="16.65" y2="16.65"/>
    </svg>
  ),
  Shield: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
    </svg>
  ),
  Disconnect: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
      <polyline points="16 17 21 12 16 7"/>
      <line x1="21" y1="12" x2="9" y2="12"/>
    </svg>
  ),
  Warning: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.3 2.9L1.8 17a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 2.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>
  ),
  Info: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>
  ),
  Clock: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
  ),
  Close: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
  ),
  Switch: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 16V4M7 4L3 8M7 4L11 8M17 8V20M17 20L21 16M17 20L13 16"/>
    </svg>
  )
};

const DEPARTMENT_BY_ROLE = { hospital: "admin", admission: "admission", lab: "lab", pharmacy: "pharmacy", doctor: "doctor" };
const DEFAULT_TAB = { hospital: "overview", admission: "registration", lab: "lab", pharmacy: "pharmacy", doctor: "doctor-workspace" };
const TAB_ROLES = {
  overview: ["hospital"],
  doctors: ["hospital"],
  registration: ["hospital", "admission"],
  appointments: ["hospital", "admission"],
  patients: ["hospital", "admission"],
  lab: ["lab"],
  pharmacy: ["pharmacy"],
  "doctor-workspace": ["doctor"],
  settings: ["hospital"],
};
const ROLE_BADGES = { hospital: "Admin", admission: "Admission", lab: "Laboratory", pharmacy: "Pharmacy", doctor: "Doctor" };
const STAFF_ROLE_LABELS = { admission: "Admission", lab: "Laboratory", pharmacy: "Pharmacy" };
const MODULE_TABS = ["registration", "appointments", "lab", "pharmacy", "doctor-workspace"];

/** Connection lifecycle as enforced by the contract. */
function connectionState(connection) {
  if (!connection) return "none";
  if (connection.active) return "active";
  if (connection.pending) return "pending";
  if (connection.requestedAt) return "request-expired";
  if (connection.expiresAt) return "ended";
  return "none";
}

const CONNECTION_LABELS = {
  active: "Authorized",
  pending: "Pending consent",
  "request-expired": "Request expired",
  ended: "Approval ended",
  none: "Not requested",
};

export default function HospitalApp({ session }) {
  const role = session.role;
  const isAdmin = role === "hospital";
  const department = DEPARTMENT_BY_ROLE[role];
  const hospitalAddress = session.hospitalAddress;
  const hospitalName = session.hospitalName || "Hospital";
  // Wallet roles (administrator, doctor) sign transactions; staff accounts never do.
  const account = session.address || "";
  const canUseTab = (tab) => Boolean(TAB_ROLES[tab]?.includes(role));

  // Navigation & UI state
  const [activeTab, setActiveTab] = useState(DEFAULT_TAB[role]);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState("");

  // Shared state
  const [chainId, setChainId] = useState(null);
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState("");
  const [status, setStatus] = useState({ type: "", msg: "", txHash: "" });
  const [refreshing, setRefreshing] = useState(false);

  // Doctor form
  const [showDoctorModal, setShowDoctorModal] = useState(false);
  const [docName, setDocName] = useState("");
  const [docSpecialty, setDocSpecialty] = useState("");
  const [docWallet, setDocWallet] = useState("");

  // Staff accounts (administrator only)
  const [staffAccounts, setStaffAccounts] = useState([]);
  const [staffForm, setStaffForm] = useState({ username: "", name: "", role: "admission", password: "" });

  // Doctor Directory Filter
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedSpecialtyFilter, setSelectedSpecialtyFilter] = useState("ALL");
  const [viewMode, setViewMode] = useState("table"); // "table" | "cards"

  // Patients and their on-chain connection state (from the API)
  const [admissionPatients, setAdmissionPatients] = useState([]);
  const [patientDoctorWallets, setPatientDoctorWallets] = useState({});

  // Patient Live Verifier
  const [verifierAddress, setVerifierAddress] = useState("");
  const [verifierResult, setVerifierResult] = useState(null);
  const [verifierLoading, setVerifierLoading] = useState(false);

  const handleCopy = (text, key) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(""), 2000);
  };

  const showError = useCallback((error) => {
    setStatus({ type: "error", msg: friendlyWalletError(error), txHash: "" });
  }, []);

  function getContract(withSigner = false) {
    return getMedChainContract({ withSigner, expectedAccount: account });
  }

  const loadDoctors = useCallback(async (fresh = false) => {
    try {
      const list = await api(`/api/hms/doctors${fresh ? "?fresh=1" : ""}`);
      setDoctors(Array.isArray(list) ? list : []);
    } catch (error) {
      showError(error);
    }
  }, [showError]);

  const loadStaff = useCallback(async () => {
    if (!isAdmin) return;
    try {
      setStaffAccounts(await api("/api/hms/staff"));
    } catch (error) {
      showError(error);
    }
  }, [isAdmin, showError]);

  const loadAdmissionPatients = useCallback(async (fresh = false) => {
    if (!["hospital", "admission"].includes(role)) return;
    try {
      const list = await api(`/api/hms/patients${fresh ? "?fresh=1" : ""}`);
      setAdmissionPatients(Array.isArray(list) ? list : []);
    } catch (error) {
      showError(error);
    }
  }, [role, showError]);

  useEffect(() => {
    loadDoctors();
    loadStaff();
    loadAdmissionPatients();
  }, [loadDoctors, loadStaff, loadAdmissionPatients]);

  // Track MetaMask's network for wallet roles. Account switches sign out (handled by the platform).
  useEffect(() => {
    if (!account || !window.ethereum) return undefined;
    window.ethereum.request({ method: "eth_chainId" }).then((hex) => setChainId(parseInt(hex, 16))).catch(() => {});
    const handleChainChanged = (hex) => setChainId(parseInt(hex, 16));
    window.ethereum.on("chainChanged", handleChainChanged);
    return () => window.ethereum.removeListener?.("chainChanged", handleChainChanged);
  }, [account]);

  const connectionsList = useMemo(() => admissionPatients
    .filter((patient) => connectionState(patient.connection) !== "none")
    .map((patient) => ({
      address: patient.wallet,
      note: `${patient.fullName} (${patient.mrn})${patient.assignedDoctorName ? ` — Dr. ${patient.assignedDoctorName}` : ""}`,
      timestamp: patient.connection.requestedAt ? patient.connection.requestedAt * 1000 : null,
      expiresAt: patient.connection.expiresAt ? patient.connection.expiresAt * 1000 : null,
      state: connectionState(patient.connection),
      isApproved: patient.connection.active,
    })), [admissionPatients]);

  async function refreshData() {
    setRefreshing(true);
    try {
      await Promise.all([loadDoctors(true), loadStaff(), loadAdmissionPatients(true)]);
      setStatus({ type: "info", msg: "Hospital data refreshed from the blockchain.", txHash: "" });
    } finally {
      setRefreshing(false);
    }
  }

  async function runTransaction(message, send) {
    setLoading(true);
    setLoadingMsg(message);
    try {
      const contract = await getContract(true);
      const tx = await send(contract);
      setLoadingMsg("Waiting for block confirmation...");
      const receipt = await tx.wait();
      return receipt.hash || tx.hash;
    } finally {
      setLoading(false);
      setLoadingMsg("");
    }
  }

  async function handleAddDoctor(e) {
    e?.preventDefault();
    if (!docName.trim() || !docSpecialty.trim() || !isValidEthereumAddress(docWallet)) {
      setStatus({ type: "error", msg: "Enter the doctor's name, specialty and a valid wallet address.", txHash: "" });
      return;
    }
    try {
      const txHash = await runTransaction(`Registering ${docName.trim()} on Sepolia...`, (contract) => contract.registerDoctor(docName.trim(), docSpecialty.trim(), docWallet.trim()));
      setStatus({ type: "success", msg: `Dr. ${docName.trim()} (${docSpecialty.trim()}) registered. They sign in with this wallet.`, txHash });
      setDocName("");
      setDocSpecialty("");
      setDocWallet("");
      setShowDoctorModal(false);
      await loadDoctors(true);
    } catch (error) {
      showError(error);
    }
  }

  async function handleRemoveDoctor(doctor) {
    if (!window.confirm(`Remove Dr. ${doctor.name} from ${hospitalName}? They will lose access to this hospital's patients.`)) return;
    try {
      const txHash = await runTransaction(`Removing Dr. ${doctor.name}...`, (contract) => contract.removeDoctor(doctor.wallet));
      setStatus({ type: "success", msg: `Dr. ${doctor.name} was removed from the directory.`, txHash });
      await loadDoctors(true);
    } catch (error) {
      showError(error);
    }
  }

  async function handleAddStaff(e) {
    e.preventDefault();
    try {
      await api("/api/hms/staff", { method: "POST", body: staffForm });
      setStatus({ type: "success", msg: `Staff account "${staffForm.username}" created. Share the password with them securely.`, txHash: "" });
      setStaffForm({ username: "", name: "", role: staffForm.role, password: "" });
      await loadStaff();
    } catch (error) {
      showError(error);
    }
  }

  async function handleRemoveStaff(username) {
    if (!window.confirm(`Remove staff account "${username}"? They are signed out immediately.`)) return;
    try {
      await api(`/api/hms/staff/${encodeURIComponent(username)}`, { method: "DELETE" });
      setStatus({ type: "success", msg: `Staff account "${username}" removed.`, txHash: "" });
      await loadStaff();
    } catch (error) {
      showError(error);
    }
  }

  async function assignDoctor(patient) {
    const selectedWallet = patientDoctorWallets[patient.id] ?? patient.assignedDoctorWallet;
    if (!selectedWallet) {
      setStatus({ type: "error", msg: "Select a doctor first.", txHash: "" });
      return false;
    }
    if (selectedWallet.toLowerCase() === patient.assignedDoctorWallet) return true;
    await api(`/api/hms/patients/${encodeURIComponent(patient.id)}`, { method: "PATCH", body: { assignedDoctorWallet: selectedWallet } });
    return true;
  }

  async function saveDoctorAssignment(patient) {
    try {
      if (!(await assignDoctor(patient))) return;
      setStatus({ type: "success", msg: `Doctor assigned to ${patient.fullName}.`, txHash: "" });
      await loadAdmissionPatients();
    } catch (error) {
      showError(error);
    }
  }

  async function connectRegisteredPatient(patient) {
    try {
      if (!(await assignDoctor(patient))) return;
      const txHash = await runTransaction("Sending the connection request on Sepolia...", (contract) => contract.requestConnection(patient.wallet));
      setStatus({ type: "success", msg: `Connection request sent to ${patient.fullName}. It expires in 24 hours if not approved.`, txHash });
      await loadAdmissionPatients(true);
    } catch (error) {
      showError(error);
    }
  }

  async function checkPatientConnectionStatus(targetAddress) {
    const addr = (targetAddress || verifierAddress).trim();
    if (!isValidEthereumAddress(addr)) {
      setStatus({ type: "error", msg: "Please enter a valid Ethereum address to verify.", txHash: "" });
      return;
    }
    setVerifierLoading(true);
    try {
      const contract = await getContract();
      const connection = await contract.getConnection(addr, hospitalAddress);
      const state = connectionState({
        active: connection.active,
        pending: connection.pending,
        requestedAt: Number(connection.requestedAt),
        expiresAt: Number(connection.expiresAt),
      });
      setVerifierResult({ address: addr, status: state === "active" ? "approved" : "pending", state, isApproved: state === "active" });
    } catch (error) {
      showError(error);
    } finally {
      setVerifierLoading(false);
    }
  }

  async function exportStaffDirectory() {
    try {
      const data = await api("/api/hms/export");
      const blob = new Blob([JSON.stringify({ ...data, contractAddress: CONTRACT_ADDRESS, network: "Sepolia (11155111)", doctors }, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `MedChain_HIS_${hospitalName.replace(/\s+/g, "_")}_Export.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatus({ type: "success", msg: "Hospital data exported as JSON.", txHash: "" });
    } catch (error) {
      showError(error);
    }
  }

  async function resetHMSData() {
    if (!window.confirm(`Remove all of ${hospitalName}'s staff accounts, patients, appointments, orders and copies from the HMS server? On-chain data is not affected.`)) return;
    try {
      await api("/api/hms/reset", { method: "POST", body: {} });
      await Promise.all([loadStaff(), loadAdmissionPatients(true)]);
      setStatus({ type: "success", msg: "This hospital's HMS demo data was removed.", txHash: "" });
    } catch (error) {
      showError(error);
    }
  }

  // Filtered Doctors
  const filteredDoctors = useMemo(() => {
    return doctors.filter((doc) => {
      const matchSearch =
        !searchTerm ||
        doc.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        doc.specialty.toLowerCase().includes(searchTerm.toLowerCase()) ||
        doc.wallet.toLowerCase().includes(searchTerm.toLowerCase());

      const matchSpecialty =
        selectedSpecialtyFilter === "ALL" ||
        doc.specialty.toLowerCase() === selectedSpecialtyFilter.toLowerCase();

      return matchSearch && matchSpecialty;
    });
  }, [doctors, searchTerm, selectedSpecialtyFilter]);

  const availableSpecialties = useMemo(() => {
    const set = new Set(doctors.map((d) => d.specialty).filter(Boolean));
    return Array.from(set);
  }, [doctors]);

  const isWrongNetwork = Boolean(account && chainId && chainId !== SEPOLIA_CHAIN_ID);

  const navItems = [
    { id: "overview", label: "Dashboard", icon: Icons.Overview },
    { id: "doctors", label: "Doctors & Staff", icon: Icons.Doctor, badge: doctors.length },
    { id: "registration", label: "Patient Registration", icon: Icons.Patients },
    { id: "appointments", label: "Appointments", icon: Icons.Overview },
    { id: "patients", label: "Patient Connections", icon: Icons.Patients, badge: connectionsList.length },
    { id: "lab", label: "Laboratory", icon: Icons.Search },
    { id: "pharmacy", label: "Pharmacy", icon: Icons.Plus },
    { id: "doctor-workspace", label: "Doctor Workspace", icon: Icons.Doctor },
    { id: "settings", label: "Hospital Settings", icon: Icons.Settings },
  ].filter((item) => canUseTab(item.id));

  return (
    <div className="his-app">
      {/* Sidebar Navigation */}
      <aside className={`his-sidebar ${isSidebarOpen ? "open" : ""}`}>
        <div className="his-sidebar-header">
          <button className="brand-wrapper brand-button" type="button" onClick={() => { setActiveTab(DEFAULT_TAB[role]); setIsSidebarOpen(false); }} title="Go to your start page">
            <div className="brand-icon-box">
              <Icons.Hospital />
            </div>
            <div className="brand-text">
              <h1>MedChain HIS</h1>
              <span>{ROLE_BADGES[role]} Portal</span>
            </div>
          </button>
        </div>

        {/* Institution Info Card */}
        <div className="hospital-chip">
          <div className="hospital-chip-avatar">
            {hospitalName.slice(0, 2).toUpperCase()}
          </div>
          <div className="hospital-chip-info">
            <div className="hospital-chip-name" title={hospitalName}>
              {hospitalName}
            </div>
            <div className="hospital-chip-status">
              <span className="pulse-dot"></span>
              <span>Sepolia Active</span>
            </div>
          </div>
        </div>

        {/* Navigation Links: only the tabs this role may use */}
        <nav className="sidebar-nav" aria-label={`${ROLE_BADGES[role]} navigation`}>
          <div className="nav-section-label">{department === "admin" ? "Management" : ROLE_BADGES[role]}</div>
          {navItems.map((item) => (
            <button
              key={item.id}
              className={`nav-button ${activeTab === item.id ? "active" : ""}`}
              onClick={() => { setActiveTab(item.id); setIsSidebarOpen(false); }}
            >
              <span className="nav-icon"><item.icon /></span>
              <span>{item.label}</span>
              {item.badge !== undefined && <span className="nav-badge">{item.badge}</span>}
            </button>
          ))}
        </nav>

        {/* Sidebar Footer with Network Status */}
        <div className="sidebar-footer">
          <div className="network-status-box">
            <div className="network-status-row">
              <span className="network-status-name">
                <span className={`pulse-dot ${isWrongNetwork ? "wrong" : ""}`} />
                <span>Sepolia Testnet</span>
              </span>
              <span className="network-status-badge">11155111</span>
            </div>
            <a
              href={getExplorerUrl(CONTRACT_ADDRESS, "address")}
              target="_blank"
              rel="noreferrer"
              className="contract-link"
              title="View Smart Contract on Sepolia Etherscan"
            >
              <span>Contract: {shortenAddress(CONTRACT_ADDRESS, 4, 4)}</span>
              <Icons.ExternalLink />
            </a>
          </div>
        </div>
      </aside>

      {/* Main Viewport */}
      <div className="his-main">
        {/* Topbar */}
        <header className="his-topbar">
          <div className="topbar-left">
            <button
              className="mobile-menu-btn"
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              title="Toggle Menu"
            >
              ☰
            </button>
            <div className="page-title-box">
              <h2>
                {activeTab === "overview" && "Hospital Overview"}
                {activeTab === "registration" && "Patient Registration & Reception"}
                {activeTab === "appointments" && "Appointment Scheduling"}
                {activeTab === "lab" && "Laboratory Order Workflow"}
                {activeTab === "pharmacy" && "Pharmacy Prescription Queue"}
                {activeTab === "doctor-workspace" && `Doctor Workspace — Dr. ${session.name || ""}`}
                {activeTab === "doctors" && "Doctor Directory & Credentialing"}
                {activeTab === "patients" && "Patient Access & Connections"}
                {activeTab === "settings" && "Hospital Profile & Blockchain Settings"}
              </h2>
              <p>
                {`${hospitalName} • MedChain Decentralized HIS`}
              </p>
            </div>
          </div>

          <div className="topbar-right">
            {/* Network pill (wallet roles only; staff accounts never sign transactions) */}
            {account && (isWrongNetwork ? (
              <div className="network-pill wrong-network">
                <span>Wrong Network</span>
                <button className="switch-net-btn" onClick={() => switchToSepolia().catch(showError)}>
                  Switch to Sepolia
                </button>
              </div>
            ) : (
              <div className="network-pill">
                <span className="pulse-dot"></span>
                <span>Sepolia Online</span>
              </div>
            ))}

            <button
              className={`refresh-btn ${refreshing ? "spinning" : ""}`}
              onClick={refreshData}
              disabled={refreshing || loading}
              title="Refresh hospital data"
            >
              <span className="refresh-icon"><Icons.Refresh /></span>
              <span>Refresh</span>
            </button>

            {/* Signed-in identity */}
            <div className="admin-wallet-pill">
              <span className="admin-role-badge">{ROLE_BADGES[role]}</span>
              <span className="admin-address-text" title={account || session.username}>
                {account ? shortenAddress(account) : session.name || session.username}
              </span>
              {account && (
                <>
                  <button
                    className="icon-action-btn"
                    onClick={() => handleCopy(account, "admin-wallet")}
                    title="Copy wallet address"
                  >
                    {copiedKey === "admin-wallet" ? <Icons.Check /> : <Icons.Copy />}
                  </button>
                  <a
                    href={getExplorerUrl(account, "address")}
                    target="_blank"
                    rel="noreferrer"
                    className="icon-action-btn"
                    title="View on Etherscan"
                  >
                    <Icons.ExternalLink />
                  </a>
                </>
              )}
            </div>

            <button className="signout-btn" type="button" onClick={logout} title="Sign out and return to the login page">
              <Icons.Disconnect />
              <span>Sign out</span>
            </button>
          </div>
        </header>

        {/* Content Area */}
        <main className="his-content">
          {/* Status / Alert Banner */}
          {status.msg && (
            <div className={`status-banner ${status.type}`}>
              <div className="status-banner-icon">
                {status.type === "success" && <Icons.Check />}
                {status.type === "error" && <Icons.Warning />}
                {status.type === "info" && <Icons.Info />}
              </div>
              <div className="status-banner-body">
                <strong>{status.type === "error" ? "Action Error" : status.type === "success" ? "Success" : "Information"}</strong>
                <div>{status.msg}</div>
                {status.txHash && (
                  <a
                    href={getExplorerUrl(status.txHash, "tx")}
                    target="_blank"
                    rel="noreferrer"
                    className="tx-link"
                  >
                    <span>View Sepolia Transaction ({shortenAddress(status.txHash, 8, 6)})</span>
                    <Icons.ExternalLink />
                  </a>
                )}
              </div>
              <button className="status-banner-close" onClick={() => setStatus({ type: "", msg: "", txHash: "" })} aria-label="Dismiss notification">
                <Icons.Close />
              </button>
            </div>
          )}

          {/* Loading Overlay */}
          {loading && (
            <div className="status-banner info" style={{ marginBottom: "20px" }}>
              <div className="refresh-icon" style={{ animation: "spin 1s linear infinite" }}>
                <Icons.Clock />
              </div>
              <div className="status-banner-body">
                <strong>Blockchain Transaction in Progress</strong>
                <div>{loadingMsg || "Waiting for Ethereum transaction confirmation..."}</div>
              </div>
            </div>
          )}

          {/* Department modules (registration, appointments, lab, pharmacy, doctor) */}
          {MODULE_TABS.includes(activeTab) && canUseTab(activeTab) && (
            <HMSModules
              module={activeTab}
              session={session}
              doctors={doctors}
              patients={admissionPatients}
              setStatus={setStatus}
              onPatientsChanged={() => loadAdmissionPatients(true)}
              onAddDoctor={isAdmin ? () => setShowDoctorModal(true) : undefined}
            />
          )}

          {canUseTab(activeTab) && (
            <>
              {/* TAB 1: OVERVIEW */}
              {activeTab === "overview" && (
                <div>
                  {/* Hero Welcome Banner */}
                  <div className="hero-hospital-banner">
                    <div className="hero-main-content">
                      <div className="hero-tagline">
                        <Icons.Shield />
                        <span>Verified Medical Institution</span>
                      </div>
                      <h2>{hospitalName}</h2>
                      <p>
                        Welcome to your MedChain Hospital Information System (HIS).
                        Manage your medical staff, verify doctor credentials, and coordinate authorized patient data exchange.
                      </p>
                    </div>
                    <div className="hero-actions">
                      <button
                        className="hero-btn-primary"
                        onClick={() => { setActiveTab("doctors"); setShowDoctorModal(true); }}
                      >
                        <Icons.Plus />
                        <span>Register Doctor</span>
                      </button>
                      <button
                        className="hero-btn-secondary"
                        onClick={() => setActiveTab("patients")}
                      >
                        <Icons.Patients />
                        <span>Connect Patient</span>
                      </button>
                    </div>
                  </div>

                  {/* 4 KPI Stat Cards */}
                  <div className="stats-grid">
                    <div className="stat-card">
                      <div className="stat-header">
                        <span className="stat-label">Registered Doctors</span>
                        <div className="stat-icon teal"><Icons.Doctor /></div>
                      </div>
                      <div className="stat-value">{doctors.length}</div>
                      <div className="stat-subtext">Active clinical staff on-chain</div>
                    </div>

                    <div className="stat-card">
                      <div className="stat-header">
                        <span className="stat-label">Institution Status</span>
                        <div className="stat-icon emerald"><Icons.Shield /></div>
                      </div>
                      <div className="stat-value" style={{ fontSize: "20px", color: "var(--success)" }}>
                        Active
                      </div>
                      <div className="stat-subtext">Registered on Ethereum Sepolia</div>
                    </div>

                    <div className="stat-card">
                      <div className="stat-header">
                        <span className="stat-label">Patient Connections</span>
                        <div className="stat-icon blue"><Icons.Patients /></div>
                      </div>
                      <div className="stat-value">{connectionsList.length}</div>
                      <div className="stat-subtext">Requests & authorized patients</div>
                    </div>

                    <div className="stat-card">
                      <div className="stat-header">
                        <span className="stat-label">Network Health</span>
                        <div className="stat-icon purple"><Icons.Hospital /></div>
                      </div>
                      <div className="stat-value" style={{ fontSize: "20px" }}>
                        Sepolia
                      </div>
                      <div className="stat-subtext">Chain ID: {SEPOLIA_CHAIN_ID}</div>
                    </div>
                  </div>

                  {/* Overview 2-Column Section */}
                  <div className="overview-grid">
                    {/* Left Column: Recent Doctors */}
                    <div className="panel-card">
                      <div className="panel-header">
                        <div className="panel-title-group">
                          <h3>Clinical Staff Roster</h3>
                          <p>Recently registered physicians and specialists</p>
                        </div>
                        <button className="panel-action-btn" onClick={() => setActiveTab("doctors")}>
                          <span>View All ({doctors.length})</span>
                          <Icons.ExternalLink />
                        </button>
                      </div>
                      <div className="panel-body" style={{ padding: 0 }}>
                        {doctors.length === 0 ? (
                          <div className="empty-state">
                            <div className="empty-state-icon"><Icons.Doctor /></div>
                            <h4>No Doctors Registered Yet</h4>
                            <p>Add doctors to your hospital directory so they can sign and access MedChain records.</p>
                            <button
                              className="btn-primary"
                              onClick={() => { setActiveTab("doctors"); setShowDoctorModal(true); }}
                            >
                              <Icons.Plus />
                              <span>Register First Doctor</span>
                            </button>
                          </div>
                        ) : (
                          <div className="data-table-wrapper">
                            <table className="his-table">
                              <thead>
                                <tr>
                                  <th>Doctor</th>
                                  <th>Specialty</th>
                                  <th>Wallet</th>
                                </tr>
                              </thead>
                              <tbody>
                                {doctors.slice(0, 5).map((doc, idx) => {
                                  const color = getSpecialtyColor(doc.specialty);
                                  return (
                                    <tr key={idx}>
                                      <td>
                                        <div className="doctor-cell">
                                          <div className="doctor-avatar">{getInitials(doc.name)}</div>
                                          <div>
                                            <div className="doctor-info-name">{doc.name}</div>
                                            <div className="doctor-info-title">Staff Physician</div>
                                          </div>
                                        </div>
                                      </td>
                                      <td>
                                        <span
                                          className="specialty-badge"
                                          style={{ background: color.bg, color: color.text, borderColor: color.border }}
                                        >
                                          {doc.specialty}
                                        </span>
                                      </td>
                                      <td>
                                        <span className="wallet-badge-code">
                                          <code>{shortenAddress(doc.wallet)}</code>
                                          <button onClick={() => handleCopy(doc.wallet, `doc-ov-${idx}`)} title="Copy address">
                                            {copiedKey === `doc-ov-${idx}` ? <Icons.Check /> : <Icons.Copy />}
                                          </button>
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right Column: Hospital Details & Protocol summary */}
                    <div className="panel-card">
                      <div className="panel-header">
                        <div className="panel-title-group">
                          <h3>Institution Profile</h3>
                          <p>Blockchain registry parameters</p>
                        </div>
                      </div>
                      <div className="panel-body">
                        <div className="info-key-value-list">
                          <div className="info-key-value-item">
                            <span className="info-label">Hospital Name</span>
                            <span className="info-val" style={{ fontFamily: "inherit" }}>{hospitalName}</span>
                          </div>

                          <div className="info-key-value-item">
                            <span className="info-label">Admin Wallet</span>
                            <span className="info-val">
                              {shortenAddress(account, 6, 4)}
                              <button
                                style={{ background: "none", border: "none", cursor: "pointer", marginLeft: "6px" }}
                                onClick={() => handleCopy(account, "admin-info")}
                              >
                                {copiedKey === "admin-info" ? <Icons.Check /> : <Icons.Copy />}
                              </button>
                            </span>
                          </div>

                          <div className="info-key-value-item">
                            <span className="info-label">Smart Contract</span>
                            <span className="info-val">
                              <a href={getExplorerUrl(CONTRACT_ADDRESS, "address")} target="_blank" rel="noreferrer">
                                {shortenAddress(CONTRACT_ADDRESS, 6, 4)}
                              </a>
                            </span>
                          </div>

                          <div className="info-key-value-item">
                            <span className="info-label">Blockchain</span>
                            <span className="info-val" style={{ color: "#0284c7" }}>Ethereum Sepolia</span>
                          </div>

                          <div className="info-key-value-item">
                            <span className="info-label">Consent Protocol</span>
                            <span className="status-pill-active">EHR Interoperability Enabled</span>
                          </div>
                        </div>

                        <div style={{ marginTop: "20px", paddingTop: "16px", borderTop: "1px solid var(--border-subtle)" }}>
                          <button
                            className="btn-secondary"
                            style={{ width: "100%", justifyContent: "center" }}
                            onClick={exportStaffDirectory}
                          >
                            <span>Download HIS Audit Export (JSON)</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: DOCTORS & STAFF */}
              {activeTab === "doctors" && (
                <div>
                  {/* Directory Toolbar */}
                  <div className="directory-toolbar">
                    <div className="search-input-wrapper">
                      <span className="search-icon"><Icons.Search /></span>
                      <input
                        className="search-input"
                        placeholder="Search by doctor name, specialty, or wallet..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                      />
                    </div>

                    <div className="toolbar-filters">
                      <select
                        className="select-filter"
                        value={selectedSpecialtyFilter}
                        onChange={(e) => setSelectedSpecialtyFilter(e.target.value)}
                      >
                        <option value="ALL">All Specialties ({doctors.length})</option>
                        {availableSpecialties.map((s, i) => (
                          <option key={i} value={s}>{s}</option>
                        ))}
                      </select>

                      <div className="view-toggle-group">
                        <button
                          className={`view-toggle-btn ${viewMode === "table" ? "active" : ""}`}
                          onClick={() => setViewMode("table")}
                          title="Table View"
                        >
                          Table
                        </button>
                        <button
                          className={`view-toggle-btn ${viewMode === "cards" ? "active" : ""}`}
                          onClick={() => setViewMode("cards")}
                          title="Card Grid View"
                        >
                          Cards
                        </button>
                      </div>

                      <button className="btn-primary" onClick={() => setShowDoctorModal(true)}>
                        <Icons.Plus />
                        <span>Register Doctor</span>
                      </button>
                    </div>
                  </div>

                  {/* Doctor List */}
                  {filteredDoctors.length === 0 ? (
                    <div className="panel-card">
                      <div className="empty-state">
                        <div className="empty-state-icon">🔍</div>
                        <h4>No Doctors Found</h4>
                        <p>
                          {searchTerm || selectedSpecialtyFilter !== "ALL"
                            ? "No doctors matched your search criteria. Try resetting the filters."
                            : "No doctors have been registered under this hospital yet."}
                        </p>
                        {searchTerm || selectedSpecialtyFilter !== "ALL" ? (
                          <button
                            className="btn-secondary"
                            onClick={() => { setSearchTerm(""); setSelectedSpecialtyFilter("ALL"); }}
                          >
                            Clear Filters
                          </button>
                        ) : (
                          <button className="btn-primary" onClick={() => setShowDoctorModal(true)}>
                            <Icons.Plus />
                            <span>Register Doctor</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ) : viewMode === "table" ? (
                    <div className="panel-card">
                      <div className="data-table-wrapper">
                        <table className="his-table">
                          <thead>
                            <tr>
                              <th>Physician Name</th>
                              <th>Department / Specialty</th>
                              <th>Ethereum Wallet Address</th>
                              <th>Verification</th>
                              <th>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredDoctors.map((doc, idx) => {
                              const color = getSpecialtyColor(doc.specialty);
                              return (
                                <tr key={idx}>
                                  <td>
                                    <div className="doctor-cell">
                                      <div className="doctor-avatar">{getInitials(doc.name)}</div>
                                      <div>
                                        <div className="doctor-info-name">{doc.name}</div>
                                        <div className="doctor-info-title">Registered Staff Physician</div>
                                      </div>
                                    </div>
                                  </td>
                                  <td>
                                    <span
                                      className="specialty-badge"
                                      style={{ background: color.bg, color: color.text, borderColor: color.border }}
                                    >
                                      {doc.specialty}
                                    </span>
                                  </td>
                                  <td>
                                    <span className="wallet-badge-code">
                                      <code>{shortenAddress(doc.wallet, 8, 6)}</code>
                                      <button onClick={() => handleCopy(doc.wallet, `table-doc-${idx}`)} title="Copy address">
                                        {copiedKey === `table-doc-${idx}` ? <Icons.Check /> : <Icons.Copy />}
                                      </button>
                                      <a
                                        href={getExplorerUrl(doc.wallet, "address")}
                                        target="_blank"
                                        rel="noreferrer"
                                        title="View on Etherscan"
                                      >
                                        <Icons.ExternalLink />
                                      </a>
                                    </span>
                                  </td>
                                  <td>
                                    <span className="status-pill-active">
                                      <span className="pulse-dot"></span>
                                      <span>On-Chain</span>
                                    </span>
                                  </td>
                                  <td>
                                    <button
                                      className="btn-secondary"
                                      style={{ padding: "4px 10px", fontSize: "11px" }}
                                      onClick={() => handleCopy(doc.wallet, `table-doc-${idx}`)}
                                    >
                                      {copiedKey === `table-doc-${idx}` ? "Copied!" : "Copy Wallet"}
                                    </button>
                                    <button
                                      className="btn-secondary"
                                      style={{ padding: "4px 10px", fontSize: "11px", marginLeft: "6px", color: "var(--danger)" }}
                                      onClick={() => handleRemoveDoctor(doc)}
                                      disabled={loading}
                                    >
                                      Remove
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    /* Cards View */
                    <div className="doctor-cards-grid">
                      {filteredDoctors.map((doc, idx) => {
                        const color = getSpecialtyColor(doc.specialty);
                        return (
                          <div className="doctor-grid-card" key={idx}>
                            <div className="doctor-card-top">
                              <div className="doctor-card-top-info">
                                <div className="doctor-avatar">{getInitials(doc.name)}</div>
                                <div className="doctor-card-details">
                                  <h4>{doc.name}</h4>
                                  <p>Hospital Clinical Staff</p>
                                </div>
                              </div>
                              <span
                                className="specialty-badge"
                                style={{ background: color.bg, color: color.text, borderColor: color.border }}
                              >
                                {doc.specialty}
                              </span>
                            </div>

                            <div className="doctor-wallet-row">
                              <span>Wallet: {shortenAddress(doc.wallet, 6, 4)}</span>
                              <button
                                style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)" }}
                                onClick={() => handleCopy(doc.wallet, `card-doc-${idx}`)}
                                title="Copy wallet"
                              >
                                {copiedKey === `card-doc-${idx}` ? <Icons.Check /> : <Icons.Copy />}
                              </button>
                            </div>

                            <div className="doctor-card-actions">
                              <span className="status-pill-active">
                                <span className="pulse-dot"></span>
                                <span>Sepolia Verified</span>
                              </span>
                              <a
                                href={getExplorerUrl(doc.wallet, "address")}
                                target="_blank"
                                rel="noreferrer"
                                className="panel-action-btn"
                                style={{ padding: "4px 8px", fontSize: "11px" }}
                              >
                                <span>Explorer</span>
                                <Icons.ExternalLink />
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Staff accounts (password sign-in for admission, laboratory, pharmacy) */}
                  <div className="panel-card" style={{ marginTop: "24px" }}>
                    <div className="panel-header">
                      <div className="panel-title-group">
                        <h3>Staff Accounts ({staffAccounts.length})</h3>
                        <p>Admission, laboratory and pharmacy staff sign in with these accounts. Doctors sign in with their registered wallet.</p>
                      </div>
                    </div>
                    <div className="panel-body">
                      <form onSubmit={handleAddStaff} className="form-grid">
                        <div className="form-group">
                          <label className="form-label" htmlFor="staff-username"><span>Username <span className="req">*</span></span></label>
                          <input id="staff-username" className="form-control" value={staffForm.username} onChange={(e) => setStaffForm((current) => ({ ...current, username: e.target.value.trim() }))} placeholder="e.g. lab.anna" autoComplete="off" required />
                        </div>
                        <div className="form-group">
                          <label className="form-label" htmlFor="staff-name"><span>Full name <span className="req">*</span></span></label>
                          <input id="staff-name" className="form-control" value={staffForm.name} onChange={(e) => setStaffForm((current) => ({ ...current, name: e.target.value }))} required />
                        </div>
                        <div className="form-group">
                          <label className="form-label" htmlFor="staff-role"><span>Department <span className="req">*</span></span></label>
                          <select id="staff-role" className="form-control" value={staffForm.role} onChange={(e) => setStaffForm((current) => ({ ...current, role: e.target.value }))}>
                            {Object.entries(STAFF_ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                          </select>
                        </div>
                        <div className="form-group">
                          <label className="form-label" htmlFor="staff-password"><span>Initial password <span className="req">*</span></span></label>
                          <input id="staff-password" className="form-control" type="password" autoComplete="new-password" value={staffForm.password} onChange={(e) => setStaffForm((current) => ({ ...current, password: e.target.value }))} placeholder="At least 10 characters" required />
                        </div>
                        <div className="form-group form-grid-full">
                          <button className="btn-primary" type="submit" disabled={!staffForm.username || !staffForm.name || staffForm.password.length < 10}>Create Staff Account</button>
                        </div>
                      </form>
                    </div>
                    <div className="data-table-wrapper">
                      {staffAccounts.length ? (
                        <table className="his-table">
                          <thead><tr><th>Username</th><th>Name</th><th>Department</th><th>Created</th><th>Actions</th></tr></thead>
                          <tbody>
                            {staffAccounts.map((account) => (
                              <tr key={account.username}>
                                <td><code>{account.username}</code></td>
                                <td>{account.name}</td>
                                <td>{STAFF_ROLE_LABELS[account.role] || account.role}</td>
                                <td>{account.createdAt ? new Date(account.createdAt).toLocaleDateString() : "—"}</td>
                                <td><button className="btn-secondary" style={{ padding: "4px 10px", fontSize: "11px", color: "var(--danger)" }} onClick={() => handleRemoveStaff(account.username)}>Remove</button></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : <div className="empty-state"><h4>No staff accounts yet</h4><p>Create accounts for your admission, laboratory and pharmacy teams.</p></div>}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: PATIENT CONNECTIONS */}
              {activeTab === "patients" && (
                <div>
                  <div className="info-callout">
                    <h3>Decentralized Patient Consent & Connection Hub</h3>
                    <p>
                      MedChain enforces patient consent on-chain. Your hospital sends a connection request; the patient approves it in the
                      patient portal. An approval lasts 24 hours, and only the assigned doctor can then work with the patient.
                    </p>
                    <div className="connection-flow-steps">
                      <div className="flow-step-item">
                        <div className="flow-step-num">1</div>
                        <div className="flow-step-text">
                          <strong>Assign a Doctor</strong>
                          <span>Admission or the administrator assigns a registered doctor.</span>
                        </div>
                      </div>
                      <div className="flow-step-item">
                        <div className="flow-step-num">2</div>
                        <div className="flow-step-text">
                          <strong>Hospital Requests Link</strong>
                          <span>The administrator wallet sends the request on Sepolia. It expires after 24 hours.</span>
                        </div>
                      </div>
                      <div className="flow-step-item">
                        <div className="flow-step-num">3</div>
                        <div className="flow-step-text">
                          <strong>Patient Approves</strong>
                          <span>The assigned doctor can open shared records and send orders while the approval is active.</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="panel-card" style={{ marginBottom: "20px" }}>
                    <div className="panel-header">
                      <div className="panel-title-group">
                        <h3>Registered Admission Patients</h3>
                        <p>{isAdmin ? "Assign a doctor and send the on-chain connection request" : "Assign each patient's doctor. The hospital administrator sends the on-chain request."}</p>
                      </div>
                      <button className="btn-secondary" type="button" onClick={() => loadAdmissionPatients(true)}>Refresh</button>
                    </div>
                    <div className="data-table-wrapper">
                      {admissionPatients.length ? (
                        <table className="his-table">
                          <thead><tr><th>MRN</th><th>Patient</th><th>Age</th><th>Phone</th><th>Doctor</th><th>Wallet</th><th>Connection</th><th>Action</th></tr></thead>
                          <tbody>{admissionPatients.map((patient) => {
                            const state = connectionState(patient.connection);
                            const selectedDoctorWallet = patientDoctorWallets[patient.id] ?? patient.assignedDoctorWallet ?? "";
                            const locked = state === "active" || state === "pending";
                            return (
                              <tr key={patient.id}>
                                <td><code>{patient.mrn}</code></td>
                                <td>{patient.fullName}</td>
                                <td>{patient.age}</td>
                                <td>{patient.phone}</td>
                                <td>
                                  <select
                                    className="form-control"
                                    style={{ minWidth: "190px" }}
                                    value={selectedDoctorWallet}
                                    disabled={locked}
                                    aria-label={`Doctor for ${patient.fullName}`}
                                    onChange={(e) => setPatientDoctorWallets((current) => ({ ...current, [patient.id]: e.target.value }))}
                                  >
                                    <option value="">Select doctor</option>
                                    {doctors.map((doctor) => (
                                      <option key={doctor.wallet} value={doctor.wallet}>{doctor.name} — {doctor.specialty}</option>
                                    ))}
                                  </select>
                                </td>
                                <td>{shortenAddress(patient.wallet)}</td>
                                <td>
                                  <span className={`status-pill-${state === "active" ? "active" : "pending"}`}>{CONNECTION_LABELS[state]}</span>
                                  {state === "active" && <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>until {new Date(patient.connection.expiresAt * 1000).toLocaleString()}</div>}
                                </td>
                                <td>
                                  {isAdmin ? (
                                    locked
                                      ? <span style={{ fontSize: "12px", color: "var(--text-muted)" }}>{state === "active" ? "Connected" : "Awaiting patient"}</span>
                                      : <button className="btn-primary" type="button" disabled={loading || !selectedDoctorWallet} onClick={() => connectRegisteredPatient(patient)}>{state === "none" ? "Send request" : "Request again"}</button>
                                  ) : (
                                    <button className="btn-secondary" type="button" disabled={locked || !selectedDoctorWallet || selectedDoctorWallet === patient.assignedDoctorWallet} onClick={() => saveDoctorAssignment(patient)}>Save doctor</button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}</tbody>
                        </table>
                      ) : <div className="empty-state"><h4>No registered patients</h4><p>Register a patient in Patient Registration to make them available here.</p></div>}
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="panel-card">
                      <div className="panel-header">
                        <div className="panel-title-group">
                          <h3>On-Chain Connection Verifier</h3>
                          <p>Check any wallet's connection with {hospitalName} directly on Sepolia</p>
                        </div>
                      </div>
                      <div className="panel-body">
                        <div className="form-group">
                          <label className="form-label" htmlFor="verifier-address">
                            <span>Patient Wallet Address</span>
                          </label>
                          <div style={{ display: "flex", gap: "8px" }}>
                            <input
                              id="verifier-address"
                              className="form-control"
                              placeholder="0x..."
                              value={verifierAddress}
                              onChange={(e) => setVerifierAddress(e.target.value.trim())}
                            />
                            <button
                              type="button"
                              className="btn-secondary"
                              onClick={() => checkPatientConnectionStatus()}
                              disabled={verifierLoading || !isValidEthereumAddress(verifierAddress)}
                            >
                              {verifierLoading ? "Checking..." : "Verify"}
                            </button>
                          </div>
                        </div>

                        {verifierResult && (
                          <div className={`verifier-result ${verifierResult.status}`}>
                            <span style={{ display: "inline-flex" }}>{verifierResult.isApproved ? <Icons.Check /> : <Icons.Clock />}</span>
                            <div>
                              <strong>{CONNECTION_LABELS[verifierResult.state]}</strong>
                              <div style={{ fontSize: "11px", fontWeight: "normal" }}>
                                Patient {shortenAddress(verifierResult.address)} · read from the MedChain contract.
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Connection history (current on-chain state per registered patient) */}
                  <div className="panel-card" style={{ marginTop: "24px" }}>
                    <div className="panel-header">
                      <div className="panel-title-group">
                        <h3>Connection Requests & History ({connectionsList.length})</h3>
                        <p>Current on-chain status for every registered patient this hospital has contacted</p>
                      </div>
                      {connectionsList.length > 0 && (
                        <button className="panel-action-btn" onClick={() => loadAdmissionPatients(true)}>
                          <Icons.Refresh />
                          <span>Re-check All Statuses</span>
                        </button>
                      )}
                    </div>
                    <div className="panel-body" style={{ padding: 0 }}>
                      {connectionsList.length === 0 ? (
                        <div className="empty-state">
                          <div className="empty-state-icon">🔗</div>
                          <h4>No Patient Requests Sent Yet</h4>
                          <p>Send a connection request from the table above to start EHR authorization.</p>
                        </div>
                      ) : (
                        <div className="data-table-wrapper">
                          <table className="his-table">
                            <thead>
                              <tr>
                                <th>Patient Wallet</th>
                                <th>Patient / Doctor</th>
                                <th>Requested</th>
                                <th>Authorization Status</th>
                              </tr>
                            </thead>
                            <tbody>
                              {connectionsList.map((conn, idx) => (
                                <tr key={conn.address}>
                                  <td>
                                    <span className="wallet-badge-code">
                                      <code>{shortenAddress(conn.address, 8, 6)}</code>
                                      <button onClick={() => handleCopy(conn.address, `conn-${idx}`)} title="Copy address">
                                        {copiedKey === `conn-${idx}` ? <Icons.Check /> : <Icons.Copy />}
                                      </button>
                                    </span>
                                  </td>
                                  <td>{conn.note}</td>
                                  <td style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                                    {conn.timestamp ? new Date(conn.timestamp).toLocaleString() : "—"}
                                  </td>
                                  <td>
                                    {conn.isApproved ? (
                                      <span className="status-pill-active">
                                        <span className="pulse-dot"></span>
                                        <span>Authorized until {new Date(conn.expiresAt).toLocaleString()}</span>
                                      </span>
                                    ) : (
                                      <span className="specialty-badge" style={{ background: "#fffbeb", color: "#92400e", borderColor: "#fde68a" }}>
                                        {CONNECTION_LABELS[conn.state]}
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: SETTINGS & CONTRACT */}
              {activeTab === "settings" && (
                <div>
                  <div className="settings-section-card">
                    <h3>Hospital Information System (HIS) Configuration</h3>
                    <p>Details and parameters of your institution's decentralization node.</p>

                    <div className="info-key-value-list">
                      <div className="info-key-value-item">
                        <span className="info-label">Institution Name</span>
                        <span className="info-val" style={{ fontFamily: "inherit" }}>{hospitalName}</span>
                      </div>

                      <div className="info-key-value-item">
                        <span className="info-label">Administrator Wallet</span>
                        <span className="info-val">
                          {account}
                          <button
                            style={{ background: "none", border: "none", cursor: "pointer", marginLeft: "8px" }}
                            onClick={() => handleCopy(account, "cfg-admin")}
                          >
                            {copiedKey === "cfg-admin" ? <Icons.Check /> : <Icons.Copy />}
                          </button>
                        </span>
                      </div>

                      <div className="info-key-value-item">
                        <span className="info-label">MedChain Smart Contract</span>
                        <span className="info-val">
                          <a href={getExplorerUrl(CONTRACT_ADDRESS, "address")} target="_blank" rel="noreferrer">
                            {CONTRACT_ADDRESS}
                          </a>
                        </span>
                      </div>

                      <div className="info-key-value-item">
                        <span className="info-label">Ethereum Chain</span>
                        <span className="info-val">Sepolia Testnet (ID: {SEPOLIA_CHAIN_ID})</span>
                      </div>

                      <div className="info-key-value-item">
                        <span className="info-label">Active Doctors Count</span>
                        <span className="info-val">{doctors.length} Registered</span>
                      </div>
                    </div>
                  </div>

                  <div className="settings-section-card">
                    <h3>Data Export & Clinical Audit</h3>
                    <p>Export your full hospital directory, doctor credentials, and patient request logs for local compliance.</p>
                    <button className="btn-primary" onClick={exportStaffDirectory}>
                      <span>Export HIS Directory to JSON</span>
                    </button>
                  </div>

                  <div className="settings-section-card">
                    <h3>Reset Demo Data</h3>
                    <p>
                      Deletes this hospital's staff accounts, patients, appointments, orders and patient copies from the HMS server.
                      On-chain data is not affected. The server allows this only when started with ALLOW_DEMO_RESET=true.
                    </p>
                    <button className="btn-secondary" style={{ color: "var(--danger)" }} onClick={resetHMSData}>
                      <span>Reset hospital demo data</span>
                    </button>
                  </div>

                  <div className="settings-section-card">
                    <h3>Decentralized Hospital Architecture</h3>
                    <div style={{ fontSize: "13px", color: "var(--text-secondary)", lineHeight: 1.6 }}>
                      <p style={{ margin: "0 0 10px" }}>
                        MedChain HIS operates directly on top of Ethereum smart contracts.
                        Unlike traditional centralized HIS systems, doctor identities and patient consent mappings are
                        immutably verified through cryptographically signed transactions.
                      </p>
                      <ul style={{ margin: 0, paddingLeft: "20px" }}>
                        <li><strong>Doctor Directory:</strong> Physicians are bound to your hospital administrator address.</li>
                        <li><strong>Patient Linkage:</strong> Requires mutual consent via the MedChain protocol before sensitive records are exchanged.</li>
                        <li><strong>Auditability:</strong> All registration and linkage operations emit standard Ethereum events verifiable on block explorers.</li>
                      </ul>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </main>

        {isAdmin && showDoctorModal && (
          <div className="modal-overlay" onClick={() => setShowDoctorModal(false)}>
            <div className="modal-content" role="dialog" aria-modal="true" aria-labelledby="doctor-modal-title" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h3 id="doctor-modal-title">Register New Doctor to Directory</h3>
                <button
                  style={{ background: "none", border: "none", fontSize: "18px", cursor: "pointer" }}
                  onClick={() => setShowDoctorModal(false)}
                  aria-label="Close"
                >
                  ✕
                </button>
              </div>
              <form onSubmit={handleAddDoctor}>
                <div className="modal-body form-grid">
                  <div className="form-group">
                    <label className="form-label" htmlFor="doctor-name">
                      <span>Doctor's Full Name <span className="req">*</span></span>
                    </label>
                    <input
                      id="doctor-name"
                      className="form-control"
                      placeholder="e.g., Dr. Sarah Jenkins, MD"
                      value={docName}
                      onChange={(e) => setDocName(e.target.value)}
                      maxLength={100}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="doctor-specialty">
                      <span>Medical Specialty <span className="req">*</span></span>
                    </label>
                    <input
                      id="doctor-specialty"
                      className="form-control"
                      placeholder="e.g., Cardiology"
                      value={docSpecialty}
                      onChange={(e) => setDocSpecialty(e.target.value)}
                      maxLength={100}
                      required
                    />
                    <div className="specialty-chips-wrapper">
                      {POPULAR_SPECIALTIES.slice(0, 8).map((spec) => (
                        <button
                          type="button"
                          key={spec}
                          className={`chip-btn ${docSpecialty === spec ? "selected" : ""}`}
                          onClick={() => setDocSpecialty(spec)}
                        >
                          {spec}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="doctor-wallet">
                      <span>Doctor's Ethereum Wallet Address <span className="req">*</span></span>
                      {docWallet && (
                        <span style={{ fontSize: "11px", fontWeight: "normal" }}>
                          {isValidEthereumAddress(docWallet) ? (
                            <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "var(--success)" }}><Icons.Check /> Valid Address</span>
                          ) : (
                            <span style={{ color: "var(--danger)" }}>Invalid 0x address</span>
                          )}
                        </span>
                      )}
                    </label>
                    <input
                      id="doctor-wallet"
                      className={`form-control ${docWallet ? (isValidEthereumAddress(docWallet) ? "is-valid" : "is-invalid") : ""}`}
                      placeholder="0x..."
                      value={docWallet}
                      onChange={(e) => setDocWallet(e.target.value.trim())}
                      required
                    />
                    <div className="form-hint">
                      The doctor signs in to MedChain with this wallet. A doctor can belong to only one hospital at a time.
                    </div>
                  </div>
                </div>

                <div className="modal-footer">
                  <button type="button" className="btn-secondary" onClick={() => setShowDoctorModal(false)}>
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={loading || !docName.trim() || !docSpecialty.trim() || !isValidEthereumAddress(docWallet)}
                  >
                    {loading ? "Registering on Blockchain..." : "Register Doctor on Sepolia"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
