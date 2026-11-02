import { useState, useEffect, useMemo, useCallback } from "react";
import { ethers } from "ethers";
import { CONTRACT_ADDRESS, CONTRACT_ABI, SEPOLIA_CHAIN_ID } from "./config";
import HMSModules from "./HMSModules";
import {
  POPULAR_SPECIALTIES,
  shortenAddress,
  isValidEthereumAddress,
  getExplorerUrl,
  getInitials,
  getSpecialtyColor,
  getStoredConnections,
  saveStoredConnection
} from "./utils";
import "./App.css";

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

export default function App() {
  // Navigation & UI state
  const [activeTab, setActiveTab] = useState("overview"); // overview, registration, appointments, encounters, lab, doctors, patients, settings
  const [showLanding, setShowLanding] = useState(true);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState("");

  // Blockchain state
  const [account, setAccount] = useState("");
  const [chainId, setChainId] = useState(null);
  const [hospitalName, setHospitalName] = useState("");
  const [isRegistered, setIsRegistered] = useState(false);
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState("");
  const [status, setStatus] = useState({ type: "", msg: "", txHash: "" });
  const [refreshing, setRefreshing] = useState(false);

  // Registration Form
  const [newHospitalName, setNewHospitalName] = useState("");

  // Doctor Form
  const [showDoctorModal, setShowDoctorModal] = useState(false);
  const [docName, setDocName] = useState("");
  const [docSpecialty, setDocSpecialty] = useState("");
  const [docWallet, setDocWallet] = useState("");
  const [docUsername, setDocUsername] = useState("");
  const [docPassword, setDocPassword] = useState("");

  // Doctor Directory Filter
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedSpecialtyFilter, setSelectedSpecialtyFilter] = useState("ALL");
  const [viewMode, setViewMode] = useState("table"); // "table" | "cards"

  // Patient Connection Form
  const [patientAddress, setPatientAddress] = useState("");
  const [patientNote, setPatientNote] = useState("");
  const [connectionsList, setConnectionsList] = useState([]);
  const [admissionPatients, setAdmissionPatients] = useState([]);
  const [connectionDoctorWallet, setConnectionDoctorWallet] = useState("");
  const [patientDoctorWallets, setPatientDoctorWallets] = useState({});
  const [department, setDepartment] = useState("landing");

  // Patient Live Verifier
  const [verifierAddress, setVerifierAddress] = useState("");
  const [verifierResult, setVerifierResult] = useState(null); // { status: "approved"|"pending"|"none", addr: "" }
  const [verifierLoading, setVerifierLoading] = useState(false);

  // Clear demo HMS browser records on a fresh application load.
  useEffect(() => {
    if (sessionStorage.getItem("medchain_hms_initial_reset_done") === "true") return;
    const keys = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key?.startsWith("medchain_his_")) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
    sessionStorage.setItem("medchain_hms_initial_reset_done", "true");
  }, []);

  // Copy helper
  const handleCopy = (text, key) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(""), 2000);
  };

  // Switch network helper
  const switchNetworkToSepolia = async () => {
    if (!window.ethereum) return;
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: `0x${SEPOLIA_CHAIN_ID.toString(16)}` }]
      });
    } catch (switchError) {
      if (switchError.code === 4902) {
        try {
          await window.ethereum.request({
            method: "wallet_addEthereumChain",
            params: [
              {
                chainId: `0x${SEPOLIA_CHAIN_ID.toString(16)}`,
                chainName: "Sepolia Test Network",
                nativeCurrency: { name: "Sepolia ETH", symbol: "SEP", decimals: 18 },
                rpcUrls: ["https://rpc.sepolia.org"],
                blockExplorerUrls: ["https://sepolia.etherscan.io"]
              }
            ]
          });
        } catch (addErr) {
          setStatus({ type: "error", msg: addErr.message });
        }
      } else {
        setStatus({ type: "error", msg: switchError.message });
      }
    }
  };

  // Get Contract instance
  async function getContract(withSigner = false) {
    if (!window.ethereum) throw new Error("Please install MetaMask to access MedChain HIS.");
    const provider = new ethers.BrowserProvider(window.ethereum);
    const network = await provider.getNetwork();
    setChainId(Number(network.chainId));
    if (Number(network.chainId) !== SEPOLIA_CHAIN_ID) {
      throw new Error("Please switch MetaMask network to Ethereum Sepolia (Chain ID: 11155111).");
    }
    const signerOrProvider = withSigner ? await provider.getSigner() : provider;
    return new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signerOrProvider);
  }

  // Connect Wallet
  async function connectWallet() {
    try {
      if (!window.ethereum) {
        setStatus({ type: "error", msg: "MetaMask not detected. Please install the browser extension." });
        return;
      }
      sessionStorage.removeItem("medchain_disconnected");
      setLoading(true);
      setLoadingMsg("Connecting administrator wallet...");
      const provider = new ethers.BrowserProvider(window.ethereum);
      const network = await provider.getNetwork();
      setChainId(Number(network.chainId));

      const accounts = await provider.send("eth_requestAccounts", []);
      if (accounts && accounts[0]) {
        const addr = accounts[0];
        setAccount(addr);
        await checkRegistration(addr);
        setConnectionsList(getStoredConnections(addr));
        setStatus({ type: "success", msg: `Connected as ${shortenAddress(addr)}` });
      }
    } catch (err) {
      console.error(err);
      setStatus({ type: "error", msg: err.shortMessage || err.message });
    } finally {
      setLoading(false);
      setLoadingMsg("");
    }
  }

  // Switch or connect a new account via MetaMask permissions request
  async function switchOrConnectNewAccount() {
    if (!window.ethereum) {
      setStatus({ type: "error", msg: "MetaMask not detected." });
      return;
    }
    try {
      sessionStorage.removeItem("medchain_disconnected");
      setLoading(true);
      setLoadingMsg("Opening MetaMask account selection...");
      // wallet_requestPermissions forces MetaMask to prompt the user to choose or connect an account
      const permissions = await window.ethereum.request({
        method: "wallet_requestPermissions",
        params: [{ eth_accounts: {} }]
      });
      const accountsPermission = permissions.find(
        (p) => p.parentCapability === "eth_accounts"
      );
      let selectedAccount = null;
      if (accountsPermission?.caveats?.[0]?.value?.[0]) {
        selectedAccount = accountsPermission.caveats[0].value[0];
      } else {
        const provider = new ethers.BrowserProvider(window.ethereum);
        const accounts = await provider.send("eth_accounts", []);
        selectedAccount = accounts[0];
      }

      if (selectedAccount) {
        setAccount(selectedAccount);
        await checkRegistration(selectedAccount);
        setConnectionsList(getStoredConnections(selectedAccount));
        setStatus({
          type: "success",
          msg: `Connected new account: ${shortenAddress(selectedAccount)}`
        });
      }
    } catch (err) {
      if (err.code === 4001 || err.code === "ACTION_REJECTED") {
        setStatus({ type: "info", msg: "Account switch canceled in MetaMask." });
      } else {
        setStatus({ type: "error", msg: err.shortMessage || err.message });
      }
    } finally {
      setLoading(false);
      setLoadingMsg("");
    }
  }

  // Disconnect wallet
  function disconnectWallet() {
    sessionStorage.setItem("medchain_disconnected", "true");
    setAccount("");
    setIsRegistered(false);
    setHospitalName("");
    setDoctors([]);
    setConnectionsList([]);
    setStatus({
      type: "info",
      msg: "Wallet disconnected. To connect a different account, click 'Switch Account' or select a different account in MetaMask."
    });
  }

  // Load Registered Doctors
  const loadDoctors = useCallback(async (adminWallet, contractInstance = null) => {
    try {
      const contract = contractInstance || (await getContract());
      const docAddresses = await contract.getHospitalDoctors(adminWallet);
      const loadedDocs = [];
      for (const addr of docAddresses) {
        try {
          const profile = await contract.doctorProfiles(addr);
          loadedDocs.push({
            name: profile.name,
            specialty: profile.specialty,
            wallet: profile.wallet
          });
        } catch (e) {
          console.warn("Failed to load doctor profile for:", addr, e);
        }
      }
      setDoctors(loadedDocs);
    } catch (err) {
      console.error("Failed to load doctors:", err);
    }
  }, []);

  // Check Hospital Registration
  const checkRegistration = useCallback(async (wallet) => {
    if (!wallet) return;
    try {
      const contract = await getContract();
      const data = await contract.hospitals(wallet);
      if (data && data.isActive) {
        setIsRegistered(true);
        setHospitalName(data.name);
        await loadDoctors(wallet, contract);
      } else {
        setIsRegistered(false);
        setHospitalName("");
      }
    } catch (err) {
      console.error("Check registration error:", err);
    }
  }, [loadDoctors]);

  // Refresh all state
  async function refreshData() {
    if (!account) return;
    setRefreshing(true);
    try {
      await checkRegistration(account);
      setConnectionsList(getStoredConnections(account));
      setStatus({ type: "info", msg: "Hospital data refreshed from blockchain." });
    } catch (err) {
      setStatus({ type: "error", msg: err.message });
    } finally {
      setRefreshing(false);
    }
  }

  // Handle Register Hospital
  async function handleRegisterHospital(e) {
    e?.preventDefault();
    if (!newHospitalName.trim()) {
      setStatus({ type: "error", msg: "Please enter a valid hospital institution name." });
      return;
    }
    setLoading(true);
    setLoadingMsg("Confirming hospital registration on Ethereum Sepolia...");
    setStatus({ type: "info", msg: "Broadcasting registration transaction to Sepolia..." });
    try {
      const contract = await getContract(true);
      const tx = await contract.registerHospital(newHospitalName.trim());
      setLoadingMsg("Waiting for block confirmation...");
      const receipt = await tx.wait();
      setIsRegistered(true);
      setHospitalName(newHospitalName.trim());
      setNewHospitalName("");
      setStatus({
        type: "success",
        msg: `Hospital "${newHospitalName.trim()}" successfully registered on MedChain!`,
        txHash: receipt.hash || tx.hash
      });
    } catch (err) {
      console.error(err);
      const msg = err.code === "ACTION_REJECTED" ? "Transaction canceled in MetaMask." : (err.reason || err.shortMessage || err.message);
      setStatus({ type: "error", msg });
    } finally {
      setLoading(false);
      setLoadingMsg("");
    }
  }

  // Handle Add Doctor
  async function handleAddDoctor(e) {
    e?.preventDefault();
    if (!docName.trim() || !docSpecialty.trim() || !docWallet.trim() || !docUsername.trim() || docPassword.length < 8) {
      setStatus({ type: "error", msg: "Complete doctor details, username, and a password of at least 8 characters." });
      return;
    }
    if (!isValidEthereumAddress(docWallet)) {
      setStatus({ type: "error", msg: "Invalid Doctor Ethereum wallet address format (0x...)." });
      return;
    }
    setLoading(true);
    setLoadingMsg(`Registering ${docName.trim()} on Sepolia...`);
    setStatus({ type: "info", msg: "Submitting doctor credentialing transaction..." });
    try {
      const contract = await getContract(true);
      const tx = await contract.registerDoctor(
        docName.trim(),
        docSpecialty.trim(),
        docWallet.trim()
      );
      setLoadingMsg("Waiting for blockchain confirmation...");
      const receipt = await tx.wait();
      setStatus({
        type: "success",
        msg: `Dr. ${docName.trim()} (${docSpecialty.trim()}) registered successfully!`,
        txHash: receipt.hash || tx.hash
      });
      setDocName("");
      setDocSpecialty("");
      setDocWallet("");
      setShowDoctorModal(false);
      if (docUsername && docPassword) {
        const apiUrl = import.meta.env.VITE_API_URL || "http://localhost:3000";
        try {
          await fetch(`${apiUrl}/api/hms/doctor-accounts`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username: docUsername.trim(), password: docPassword, name: docName.trim(), wallet: docWallet.trim(), specialty: docSpecialty.trim(), hospital: hospitalName || account })
          });
        } catch (apiError) {
          console.warn("Doctor account API unavailable; account credentials were not persisted.", apiError);
        }
      }
      setDocUsername("");
      setDocPassword("");
      await loadDoctors(account);
    } catch (err) {
      console.error(err);
      const msg = err.code === "ACTION_REJECTED" ? "Transaction canceled in MetaMask." : (err.reason || err.shortMessage || err.message);
      setStatus({ type: "error", msg });
    } finally {
      setLoading(false);
      setLoadingMsg("");
    }
  }

  async function loadAdmissionPatients() {
    if (!account) return;
    try {
      const apiUrl = import.meta.env.VITE_API_URL || "http://localhost:3000";
      const response = await fetch(`${apiUrl}/api/hms/patients?hospitalAddress=${encodeURIComponent(account)}`);
      const data = await response.json();
      const patients = Array.isArray(data) ? data : [];
      setAdmissionPatients(patients);

      if (patients.length && isValidEthereumAddress(account)) {
        try {
          const contract = await getContract();
          const updatedConnections = getStoredConnections(account).filter((item) => !item.expiresAt || item.expiresAt > Date.now());
          for (const patient of patients) {
            if (!isValidEthereumAddress(patient.wallet)) continue;
            const expired = patient.connectionExpiresAt && new Date(patient.connectionExpiresAt).getTime() <= Date.now();
            const isApproved = expired ? false : await contract.hospitalConnections(patient.wallet, account);
            const index = updatedConnections.findIndex((item) => item.address?.toLowerCase() === patient.wallet.toLowerCase());
            if (index >= 0) {
              updatedConnections[index] = { ...updatedConnections[index], isApproved };
            } else if (isApproved) {
              updatedConnections.push({ address: patient.wallet, note: `Admission registration: ${patient.fullName} (${patient.mrn})`, timestamp: new Date().toISOString(), isApproved: true });
            }

            await fetch(`${apiUrl}/api/hms/patients/status`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ patientAddress: patient.wallet, hospitalAddress: account, approved: isApproved })
            }).catch(() => {});
          }
          updatedConnections.forEach((item) => saveStoredConnection(account, item));
          setConnectionsList(updatedConnections);
        } catch (error) {
          console.warn("Could not refresh on-chain patient approvals:", error);
        }
      }
    } catch {
      setAdmissionPatients([]);
    }
  }

  async function connectRegisteredPatient(patient) {
    const selectedWallet = patientDoctorWallets[patient.mrn] || patient.assignedDoctorWallet || connectionDoctorWallet;
    if (!selectedWallet) {
      setStatus({ type: "error", msg: "Select the doctor before sending the patient connection request." });
      return;
    }
    const doctor = doctors.find((item) => item.wallet?.toLowerCase() === selectedWallet.toLowerCase());
    if (!doctor) {
      setStatus({ type: "error", msg: "Selected doctor is no longer available. Select another doctor." });
      return;
    }
    setPatientAddress(patient.wallet);
    const note = `Admission registration: ${patient.fullName} (${patient.mrn}) — Assigned to Dr. ${doctor.name}`;
    setPatientNote(note);
    await handleHMSPatientRequest(patient.wallet, note);
    try {
      const apiUrl = import.meta.env.VITE_API_URL || "http://localhost:3000";
      await fetch(`${apiUrl}/api/hms/patients/${encodeURIComponent(patient.mrn)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignedDoctorWallet: doctor.wallet, assignedDoctorName: doctor.name })
      });
      await loadAdmissionPatients();
    } catch {}
  }

  async function handleHMSPatientRequest(address, note) {
    if (!isValidEthereumAddress(address)) {
      throw new Error("Patient wallet address is invalid.");
    }
    const contract = await getContract(true);
    const tx = await contract.requestConnection(address);
    const receipt = await tx.wait();
    const connItem = {
      address,
      note: note || "Hospital patient registration",
      timestamp: new Date().toISOString(),
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      txHash: receipt.hash || tx.hash,
      isApproved: false
    };
    saveStoredConnection(account, connItem);
    setConnectionsList(getStoredConnections(account));
    try {
      await fetch(`${import.meta.env.VITE_API_URL || "http://localhost:3000"}/api/hms/patients/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientAddress: address, hospitalAddress: account, approved: false, connectionRequested: true })
      });
    } catch {}
    return connItem;
  }

  // Handle Request Patient Connection
  async function handleRequestConnection(e) {
    e?.preventDefault();
    if (!connectionDoctorWallet) {
      setStatus({ type: "error", msg: "Select a doctor before sending the patient connection request." });
      return;
    }
    if (!patientAddress.trim()) {
      setStatus({ type: "error", msg: "Please enter patient's Ethereum wallet address." });
      return;
    }
    if (!isValidEthereumAddress(patientAddress)) {
      setStatus({ type: "error", msg: "Invalid patient wallet address format (0x...)." });
      return;
    }
    setLoading(true);
    setLoadingMsg("Broadcasting connection request on Sepolia...");
    setStatus({ type: "info", msg: "Emitting on-chain patient connection event..." });
    try {
      const selectedDoctor = doctors.find((doctor) => doctor.wallet?.toLowerCase() === connectionDoctorWallet.toLowerCase());
      const admissionNote = patientNote.trim() || "Clinical Intake";
      const finalNote = selectedDoctor ? `${admissionNote} — Assigned to Dr. ${selectedDoctor.name}` : admissionNote;
      const contract = await getContract(true);
      const tx = await contract.requestConnection(patientAddress.trim());
      setLoadingMsg("Waiting for block confirmation...");
      const receipt = await tx.wait();

      // Persist in local storage for HIS connection log
      const connItem = {
        address: patientAddress.trim(),
        note: finalNote,
        timestamp: new Date().toISOString(),
        expiresAt: Date.now() + 24 * 60 * 60 * 1000,
        txHash: receipt.hash || tx.hash,
        isApproved: false
      };
      saveStoredConnection(account, connItem);
      setConnectionsList(getStoredConnections(account));

      try {
        await fetch(`${import.meta.env.VITE_API_URL || "http://localhost:3000"}/api/hms/patients/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ patientAddress: patientAddress.trim(), hospitalAddress: account, approved: false, connectionRequested: true })
        });
      } catch {}

      const assignedDoctor = doctors.find((doctor) => doctor.wallet?.toLowerCase() === connectionDoctorWallet.toLowerCase());
      const registeredPatient = admissionPatients.find((patient) => patient.wallet?.toLowerCase() === patientAddress.trim().toLowerCase());
      if (registeredPatient && assignedDoctor) {
        try {
          const apiUrl = import.meta.env.VITE_API_URL || "http://localhost:3000";
          await fetch(`${apiUrl}/api/hms/patients/${encodeURIComponent(registeredPatient.mrn)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ assignedDoctorWallet: assignedDoctor.wallet, assignedDoctorName: assignedDoctor.name })
          });
          await loadAdmissionPatients();
        } catch {}
      }

      setStatus({
        type: "success",
        msg: `Connection request sent to patient ${shortenAddress(patientAddress.trim())}!`,
        txHash: receipt.hash || tx.hash
      });
      setPatientAddress("");
      setPatientNote("");
    } catch (err) {
      console.error(err);
      const msg = err.code === "ACTION_REJECTED" ? "Transaction canceled in MetaMask." : (err.reason || err.shortMessage || err.message);
      setStatus({ type: "error", msg });
    } finally {
      setLoading(false);
      setLoadingMsg("");
    }
  }

  // Live Patient Connection Status Verifier
  async function checkPatientConnectionStatus(targetAddress) {
    const addr = (targetAddress || verifierAddress).trim();
    if (!isValidEthereumAddress(addr)) {
      setStatus({ type: "error", msg: "Please enter a valid Ethereum address to verify." });
      return;
    }
    setVerifierLoading(true);
    try {
      const contract = await getContract();
      const isApproved = await contract.hospitalConnections(addr, account);
      const resultObj = {
        address: addr,
        status: isApproved ? "approved" : "pending",
        isApproved
      };
      setVerifierResult(resultObj);

      // Also update local list if present
      if (connectionsList.some((c) => c.address.toLowerCase() === addr.toLowerCase())) {
        const updated = connectionsList.map((c) => {
          if (c.address.toLowerCase() === addr.toLowerCase()) {
            return { ...c, isApproved };
          }
          return c;
        });
        localStorage.setItem(`medchain_his_connections_${account.toLowerCase()}`, JSON.stringify(updated));
        setConnectionsList(updated);
      }
    } catch (err) {
      console.error(err);
      setStatus({ type: "error", msg: `Verification failed: ${err.message}` });
    } finally {
      setVerifierLoading(false);
    }
  }

  // Export Staff Directory to JSON
  function exportStaffDirectory() {
    const hmsSuffix = account?.toLowerCase() || "local";
    const readHMS = (key) => {
      try { return JSON.parse(localStorage.getItem(`${key}_${hmsSuffix}`) || "[]"); }
      catch { return []; }
    };
    const data = {
      hospital: hospitalName,
      adminWallet: account,
      contractAddress: CONTRACT_ADDRESS,
      network: "Sepolia (11155111)",
      exportedAt: new Date().toISOString(),
      doctorsCount: doctors.length,
      doctors,
      connections: connectionsList,
      patients: readHMS("medchain_his_patients"),
      appointments: readHMS("medchain_his_appointments"),
      encounters: readHMS("medchain_his_encounters"),
      labOrders: readHMS("medchain_his_lab_orders")
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `MedChain_HIS_${hospitalName.replace(/\s+/g, "_")}_Export.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus({ type: "success", msg: "Hospital directory exported as JSON." });
  }

  // Event Listeners for MetaMask
  useEffect(() => {
    if (!window.ethereum) return;

    const handleAccountsChanged = (accounts) => {
      if (accounts.length === 0) {
        disconnectWallet();
      } else if (!account || accounts[0].toLowerCase() !== account.toLowerCase()) {
        sessionStorage.removeItem("medchain_disconnected");
        const newAccount = accounts[0];
        setAccount(newAccount);
        checkRegistration(newAccount);
        setConnectionsList(getStoredConnections(newAccount));
        setStatus({ type: "info", msg: `Active wallet changed to ${shortenAddress(newAccount)}` });
      }
    };

    const handleChainChanged = (chainHex) => {
      const newChainId = parseInt(chainHex, 16);
      setChainId(newChainId);
      if (account) {
        checkRegistration(account);
      }
    };

    window.ethereum.on("accountsChanged", handleAccountsChanged);
    window.ethereum.on("chainChanged", handleChainChanged);

    // Initial silent check if already connected
    if (sessionStorage.getItem("medchain_disconnected") !== "true") {
      window.ethereum.request({ method: "eth_accounts" }).then((accounts) => {
        if (accounts && accounts[0]) {
          const addr = accounts[0];
          setAccount(addr);
          checkRegistration(addr);
          setConnectionsList(getStoredConnections(addr));
        }
      }).catch(console.error);
    }

    return () => {
      if (window.ethereum.removeListener) {
        window.ethereum.removeListener("accountsChanged", handleAccountsChanged);
        window.ethereum.removeListener("chainChanged", handleChainChanged);
      }
    };
  }, [account, checkRegistration]);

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

  // Unique specialties
  useEffect(() => {
    if (activeTab === "patients") loadAdmissionPatients();
  }, [activeTab, account]);

  const availableSpecialties = useMemo(() => {
    const set = new Set(doctors.map((d) => d.specialty).filter(Boolean));
    return Array.from(set);
  }, [doctors]);

  // Is connected to wrong network
  const isWrongNetwork = chainId && chainId !== SEPOLIA_CHAIN_ID;

  function enterDepartment(tab) {
    setActiveTab(tab);
    setShowLanding(false);
    setIsSidebarOpen(false);
    if (tab === "registration" || tab === "appointments") setDepartment("admission");
    else if (tab === "doctor-workspace") setDepartment("doctor");
    else if (tab === "lab") setDepartment("lab");
    else if (tab === "pharmacy") setDepartment("pharmacy");
    else setDepartment("admin");
  }

  async function resetHMSData() {
    if (!window.confirm("Remove all HMS doctor accounts, patients, orders, copies, and audit records?")) return;
    try {
      const apiUrl = import.meta.env.VITE_API_URL || "http://localhost:3000";
      await fetch(`${apiUrl}/api/hms/reset`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      Object.keys(localStorage).filter((key) => key.startsWith("medchain_his_")).forEach((key) => localStorage.removeItem(key));
      setDoctors([]);
      setConnectionsList([]);
      setStatus({ type: "success", msg: "All shared HMS demo data has been removed." });
    } catch {
      setStatus({ type: "error", msg: "Could not reset the HMS data store." });
    }
    enterDepartment("overview");
  }

  if (showLanding) {
    return (
      <main className="hms-landing">
        <div className="hms-landing-brand"><div className="hms-landing-mark"><Icons.Hospital /></div><div><h1>MedChain HIS</h1><p>Hospital operations portal</p></div></div>
        <div className="hms-landing-content">
          <div className="hms-landing-heading"><span>Hospital departments</span><h2>Select a service to continue</h2></div>
          <div className="hms-landing-grid">
            <button className="hms-department-card admission" onClick={() => enterDepartment("registration")}><div className="department-icon"><Icons.Patients /></div><div><h3>Admission</h3><p>Register patients and add doctor accounts</p></div><span>Open department →</span></button>
            <button className="hms-department-card doctor" onClick={() => enterDepartment("doctor-workspace")}><div className="department-icon"><Icons.Doctor /></div><div><h3>Doctor</h3><p>Sign in and view assigned patients</p></div><span>Open department →</span></button>
            <button className="hms-department-card lab" onClick={() => enterDepartment("lab")}><div className="department-icon"><Icons.Search /></div><div><h3>Laboratory</h3><p>Manage test orders and results</p></div><span>Open department →</span></button>
            <button className="hms-department-card pharmacy" onClick={() => enterDepartment("pharmacy")}><div className="department-icon"><Icons.Plus /></div><div><h3>Pharmacy</h3><p>Dispense prescriptions and medicines</p></div><span>Open department →</span></button>
            <button className="hms-department-card admin" onClick={resetHMSData}><div className="department-icon"><Icons.Settings /></div><div><h3>Admin</h3><p>Reset HMS demo data and manage the hospital</p></div><span>Reset & open →</span></button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className="his-app">
      {/* Sidebar Navigation */}
      <aside className={`his-sidebar ${isSidebarOpen ? "open" : ""}`}>
        <div className="his-sidebar-header">
          <button className="brand-wrapper brand-button" type="button" onClick={() => { setShowLanding(true); setIsSidebarOpen(false); }} title="Return to department landing page">
            <div className="brand-icon-box">
              <Icons.Hospital />
            </div>
            <div className="brand-text">
              <h1>MedChain HIS</h1>
              <span>Hospital Portal</span>
            </div>
          </button>
        </div>

        {/* Institution Info Card */}
        {account && isRegistered ? (
          <div className="hospital-chip">
            <div className="hospital-chip-avatar">
              {hospitalName ? hospitalName.slice(0, 2).toUpperCase() : "HI"}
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
        ) : null}

        {/* Navigation Links */}
        <nav className="sidebar-nav">
          <button className="nav-button" onClick={() => setShowLanding(true)}><span className="nav-icon"><Icons.Overview /></span><span>Department Landing</span></button>
          <div className="nav-section-label">Management</div>
          <button
            style={{ display: department === "admission" || department === "admin" ? undefined : "none" }}
            className={`nav-button ${activeTab === "overview" ? "active" : ""}`}
            onClick={() => { setActiveTab("overview"); setIsSidebarOpen(false); }}
          >
            <span className="nav-icon"><Icons.Overview /></span>
            <span>Dashboard</span>
          </button>

          <button
            style={{ display: department === "admin" ? undefined : "none" }}
            className={`nav-button ${activeTab === "doctors" ? "active" : ""}`}
            onClick={() => { setActiveTab("doctors"); setIsSidebarOpen(false); }}
          >
            <span className="nav-icon"><Icons.Doctor /></span>
            <span>Doctors & Staff</span>
            <span className="nav-badge">{doctors.length}</span>
          </button>

          <button
            style={{ display: department === "admission" ? undefined : "none" }}
            className={`nav-button ${activeTab === "registration" ? "active" : ""}`}
            onClick={() => { setActiveTab("registration"); setIsSidebarOpen(false); }}
          ><span className="nav-icon"><Icons.Patients /></span><span>Patient Registration</span></button>

          <button
            style={{ display: department === "admission" ? undefined : "none" }}
            className={`nav-button ${activeTab === "appointments" ? "active" : ""}`}
            onClick={() => { setActiveTab("appointments"); setIsSidebarOpen(false); }}
          ><span className="nav-icon"><Icons.Overview /></span><span>Appointments</span></button>

          <button
            style={{ display: "none" }}
            className={`nav-button ${activeTab === "encounters" ? "active" : ""}`}
            onClick={() => { setActiveTab("encounters"); setIsSidebarOpen(false); }}
          ><span className="nav-icon"><Icons.Doctor /></span><span>Clinical Encounters</span></button>

          <button
            style={{ display: department === "lab" ? undefined : "none" }}
            className={`nav-button ${activeTab === "lab" ? "active" : ""}`}
            onClick={() => { setActiveTab("lab"); setIsSidebarOpen(false); }}
          ><span className="nav-icon"><Icons.Search /></span><span>Laboratory</span></button>

          <button
            style={{ display: department === "pharmacy" ? undefined : "none" }}
            className={`nav-button ${activeTab === "pharmacy" ? "active" : ""}`}
            onClick={() => { setActiveTab("pharmacy"); setIsSidebarOpen(false); }}
          ><span className="nav-icon"><Icons.Plus /></span><span>Pharmacy</span></button>

          <button
            style={{ display: department === "doctor" ? undefined : "none" }}
            className={`nav-button ${activeTab === "doctor-workspace" ? "active" : ""}`}
            onClick={() => { setActiveTab("doctor-workspace"); setIsSidebarOpen(false); }}
          ><span className="nav-icon"><Icons.Doctor /></span><span>Doctor Login</span></button>

          <button
            style={{ display: department === "admission" || department === "admin" ? undefined : "none" }}
            className={`nav-button ${activeTab === "patients" ? "active" : ""}`}
            onClick={() => { setActiveTab("patients"); setIsSidebarOpen(false); }}
          >
            <span className="nav-icon"><Icons.Patients /></span>
            <span>Patient Connections</span>
            <span className="nav-badge">{connectionsList.length}</span>
          </button>

          <div className="nav-section-label" style={{ marginTop: "12px" }}>System</div>
          <button
            style={{ display: department === "admin" ? undefined : "none" }}
            className={`nav-button ${activeTab === "settings" ? "active" : ""}`}
            onClick={() => { setActiveTab("settings"); setIsSidebarOpen(false); }}
          >
            <span className="nav-icon"><Icons.Settings /></span>
            <span>Hospital Settings</span>
          </button>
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
                {activeTab === "encounters" && "Clinical Encounters & EMR Lite"}
                {activeTab === "lab" && "Laboratory Order Workflow"}
                {activeTab === "pharmacy" && "Pharmacy Prescription Queue"}
                {activeTab === "doctor-workspace" && "Doctor Login & Patient Workspace"}
                {activeTab === "doctors" && "Doctor Directory & Credentialing"}
                {activeTab === "patients" && "Patient Access & Connections"}
                {activeTab === "settings" && "Hospital Profile & Blockchain Settings"}
              </h2>
              <p>
                {hospitalName ? `${hospitalName} • MedChain Decentralized HIS` : "Decentralized Hospital Information System"}
              </p>
            </div>
          </div>

          <div className="topbar-right">
            {/* Network pill */}
            {isWrongNetwork ? (
              <div className="network-pill wrong-network">
                <span>Wrong Network</span>
                <button className="switch-net-btn" onClick={switchNetworkToSepolia}>
                  Switch to Sepolia
                </button>
              </div>
            ) : (
              <div className="network-pill">
                <span className="pulse-dot"></span>
                <span>Sepolia Online</span>
              </div>
            )}

            {/* Refresh button */}
            {account && (
              <button
                className={`refresh-btn ${refreshing ? "spinning" : ""}`}
                onClick={refreshData}
                disabled={refreshing || loading}
                title="Refresh blockchain data"
              >
                <span className="refresh-icon"><Icons.Refresh /></span>
                <span>Refresh</span>
              </button>
            )}

            {/* Admin wallet pill */}
            {account ? (
              <div className="admin-wallet-pill">
                <span className="admin-role-badge">Admin</span>
                <span className="admin-address-text">{shortenAddress(account)}</span>
                <button
                  className="icon-action-btn"
                  onClick={() => handleCopy(account, "admin-wallet")}
                  title="Copy admin address"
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
                <button
                  className="icon-action-btn disconnect-btn"
                  onClick={disconnectWallet}
                  title="Disconnect wallet"
                >
                  <Icons.Disconnect />
                </button>
              </div>
            ) : (
              <button className="btn-primary" onClick={connectWallet} disabled={loading}>
                Connect Admin Wallet
              </button>
            )}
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

          {/* 1. NOT CONNECTED STATE */}
          {!account && (
            <div className="onboarding-container">
              <div className="onboarding-card">
                <div className="onboarding-logo">
                  <Icons.Hospital />
                </div>
                <h2>MedChain Hospital Information System</h2>
                <p>
                  Secure, decentralized administration portal for healthcare institutions.
                  Manage physician credentialing on Ethereum Sepolia and connect seamlessly with patient electronic health records.
                </p>

                <div className="onboarding-features-list">
                  <div className="onboarding-feat-item">
                    <strong><Icons.Doctor /> Doctor Directory</strong>
                    <span>Issue cryptographically verifiable physician profiles directly on-chain.</span>
                  </div>
                  <div className="onboarding-feat-item">
                    <strong><Icons.Shield /> Patient Consent</strong>
                    <span>Send cryptographic connection requests to patient wallets for authorized EHR access.</span>
                  </div>
                  <div className="onboarding-feat-item">
                    <strong><Icons.Check /> Sepolia Powered</strong>
                    <span>Zero centralized vendor lock-in. Permanent hospital identity on public Ethereum testnet.</span>
                  </div>
                </div>

                <button className="btn-primary" style={{ padding: "14px 28px", fontSize: "15px" }} onClick={connectWallet}>
                  Connect Hospital Administrator Wallet
                </button>
              </div>
            </div>
          )}

          {/* Department workspaces are independent of the hospital administrator wallet. */}
          {["doctor", "lab", "pharmacy"].includes(department) && (
            <HMSModules
              module={activeTab}
              account={account}
              doctors={doctors}
              connections={connectionsList}
              setStatus={setStatus}
              onPatientRegistered={loadAdmissionPatients}
              onAddDoctor={() => setShowDoctorModal(true)}
            />
          )}

          {/* 2. CONNECTED BUT UNREGISTERED STATE */}
          {account && !isRegistered && !["doctor", "lab", "pharmacy"].includes(department) && (
            <div className="onboarding-container">
              <div className="onboarding-card">
                <div className="onboarding-logo">
                  <Icons.Shield />
                </div>
                <h2>Register Your Medical Institution</h2>
                <p>
                  Your administrator wallet is connected ({shortenAddress(account)}).
                  Complete the one-time registration to create your hospital profile on the MedChain smart contract.
                </p>

                <form onSubmit={handleRegisterHospital} style={{ maxWidth: "460px", margin: "0 auto", textAlign: "left" }}>
                  <div className="form-group" style={{ marginBottom: "20px" }}>
                    <label className="form-label">
                      <span>Hospital / Institution Name <span className="req">*</span></span>
                    </label>
                    <input
                      className="form-control"
                      placeholder="e.g., Mount Sinai Medical Center"
                      value={newHospitalName}
                      onChange={(e) => setNewHospitalName(e.target.value)}
                      required
                    />
                    <div className="form-hint">
                      This name will be publicly visible and associated with your admin address on Sepolia.
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="btn-primary"
                    style={{ width: "100%", padding: "12px" }}
                    disabled={loading || !newHospitalName.trim()}
                  >
                    {loading ? "Registering on Blockchain..." : "Register Hospital on Ethereum"}
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* 3. REGISTERED HOSPITAL DASHBOARD */}
          {account && isRegistered && (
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

              {/* HMS operations modules */}
              {["registration", "appointments", "encounters"].includes(activeTab) && (
                <HMSModules
                  module={activeTab}
                  account={account}
                  doctors={doctors}
                  connections={connectionsList}
                  setStatus={setStatus}
                  onPatientRegistered={loadAdmissionPatients}
                  onAddDoctor={() => setShowDoctorModal(true)}
                />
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

                  {/* Add Doctor Modal Dialog */}
                  {showDoctorModal && (
                    <div className="modal-overlay" onClick={() => setShowDoctorModal(false)}>
                      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                          <h3>Register New Doctor to Directory</h3>
                          <button
                            style={{ background: "none", border: "none", fontSize: "18px", cursor: "pointer" }}
                            onClick={() => setShowDoctorModal(false)}
                          >
                            ✕
                          </button>
                        </div>
                        <form onSubmit={handleAddDoctor}>
                          <div className="modal-body form-grid">
                            <div className="form-group">
                              <label className="form-label">
                                <span>Doctor's Full Name <span className="req">*</span></span>
                              </label>
                              <input
                                className="form-control"
                                placeholder="e.g., Dr. Sarah Jenkins, MD"
                                value={docName}
                                onChange={(e) => setDocName(e.target.value)}
                                required
                              />
                            </div>

                            <div className="form-group">
                              <label className="form-label">
                                <span>Medical Specialty <span className="req">*</span></span>
                              </label>
                              <input
                                className="form-control"
                                placeholder="e.g., Cardiology"
                                value={docSpecialty}
                                onChange={(e) => setDocSpecialty(e.target.value)}
                                required
                              />
                              <div className="specialty-chips-wrapper">
                                {POPULAR_SPECIALTIES.slice(0, 8).map((spec, i) => (
                                  <button
                                    type="button"
                                    key={i}
                                    className={`chip-btn ${docSpecialty === spec ? "selected" : ""}`}
                                    onClick={() => setDocSpecialty(spec)}
                                  >
                                    {spec}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="form-group">
                              <label className="form-label">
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
                                className={`form-control ${
                                  docWallet ? (isValidEthereumAddress(docWallet) ? "is-valid" : "is-invalid") : ""
                                }`}
                                placeholder="0x..."
                                value={docWallet}
                                onChange={(e) => setDocWallet(e.target.value.trim())}
                                required
                              />
                              <div className="form-hint">
                                The doctor will use this wallet to authenticate and decrypt patient records in MedChain.
                              </div>
                            </div>

                            <div className="form-group">
                              <label className="form-label"><span>Doctor Login Username</span></label>
                              <input className="form-control" value={docUsername} onChange={(e) => setDocUsername(e.target.value)} placeholder="e.g. sarah.jenkins" />
                            </div>
                            <div className="form-group">
                              <label className="form-label"><span>Doctor Login Password</span></label>
                              <input className="form-control" type="password" value={docPassword} onChange={(e) => setDocPassword(e.target.value)} placeholder="Minimum 8 characters" />
                              <div className="form-hint">Links this login to the doctor wallet and HIS dashboard.</div>
                            </div>
                          </div>

                          <div className="modal-footer">
                            <button
                              type="button"
                              className="btn-secondary"
                              onClick={() => setShowDoctorModal(false)}
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              className="btn-primary"
                              disabled={loading || !docName || !docSpecialty || !isValidEthereumAddress(docWallet) || !docUsername.trim() || docPassword.length < 8}
                            >
                              {loading ? "Registering on Blockchain..." : "Register Doctor on Sepolia"}
                            </button>
                          </div>
                        </form>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: PATIENT CONNECTIONS */}
              {activeTab === "patients" && (
                <div>
                  {/* Explanation Banner */}
                  <div className="info-callout">
                    <h3>Decentralized Patient Consent & Connection Hub</h3>
                    <p>
                      MedChain enforces sovereign patient privacy.
                      Before your clinical staff can access records, your hospital sends a cryptographic connection request.
                      Once approved by the patient in their MedChain portal, bi-directional EHR sharing is authorized.
                    </p>
                    <div className="connection-flow-steps">
                      <div className="flow-step-item">
                        <div className="flow-step-num">1</div>
                        <div className="flow-step-text">
                          <strong>Hospital Requests Link</strong>
                          <span>Hospital admin sends connection request to patient address on Sepolia.</span>
                        </div>
                      </div>
                      <div className="flow-step-item">
                        <div className="flow-step-num">2</div>
                        <div className="flow-step-text">
                          <strong>Patient Approves in Portal</strong>
                          <span>Patient receives the request in their MedChain DApp and approves connection.</span>
                        </div>
                      </div>
                      <div className="flow-step-item">
                        <div className="flow-step-num">3</div>
                        <div className="flow-step-text">
                          <strong>Secure Record Access</strong>
                          <span>Physicians can access authorized health records and file encrypted lab results.</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="panel-card" style={{ marginBottom: "20px" }}>
                    <div className="panel-header">
                      <div className="panel-title-group">
                        <h3>Registered Admission Patients</h3>
                        <p>Select a patient to send the MedChain connection request</p>
                      </div>
                      <button className="btn-secondary" type="button" onClick={loadAdmissionPatients}>Refresh</button>
                    </div>
                    <div className="data-table-wrapper">
                      {admissionPatients.length ? (
                        <table className="his-table">
                          <thead><tr><th>MRN</th><th>Patient</th><th>Age</th><th>Phone</th><th>Doctor</th><th>Wallet</th><th>Action</th></tr></thead>
                          <tbody>{admissionPatients.map((patient) => {
                            const existingConnection = connectionsList.find((item) => item.address?.toLowerCase() === patient.wallet?.toLowerCase());
                            const selectedDoctorWallet = patientDoctorWallets[patient.mrn] || patient.assignedDoctorWallet || "";
                            return (
                              <tr key={patient.mrn}>
                                <td><code>{patient.mrn}</code></td>
                                <td>{patient.fullName}</td>
                                <td>{patient.age}</td>
                                <td>{patient.phone}</td>
                                <td>
                                  <select
                                    className="form-control"
                                    style={{ minWidth: "190px" }}
                                    value={selectedDoctorWallet}
                                    disabled={Boolean(existingConnection)}
                                    onChange={(e) => setPatientDoctorWallets((current) => ({ ...current, [patient.mrn]: e.target.value }))}
                                  >
                                    <option value="">Select doctor</option>
                                    {doctors.map((doctor, index) => (
                                      <option key={`${doctor.wallet}-${index}`} value={doctor.wallet}>{doctor.name} — {doctor.specialty}</option>
                                    ))}
                                  </select>
                                </td>
                                <td>{shortenAddress(patient.wallet)}</td>
                                <td>{existingConnection ? <span className={`status-pill-${existingConnection.isApproved ? "active" : "pending"}`}>{existingConnection.isApproved ? "Approved" : "Request Sent"}</span> : <button className="btn-primary" type="button" disabled={loading || !selectedDoctorWallet} onClick={() => connectRegisteredPatient(patient)}>Connect</button>}</td>
                              </tr>
                            );
                          })}</tbody>
                        </table>
                      ) : <div className="empty-state"><h4>No registered patients</h4><p>Register a patient from Admission to make it available here.</p></div>}
                    </div>
                  </div>

                  <div className="overview-grid">
                    {/* Left Column: Send Request Form */}
                    <div className="panel-card">
                      <div className="panel-header">
                        <div className="panel-title-group">
                          <h3>Request Patient Connection</h3>
                          <p>Send an on-chain connection invite to a patient wallet</p>
                        </div>
                      </div>
                      <div className="panel-body">
                        <form onSubmit={handleRequestConnection} className="form-grid">
                          <div className="form-group">
                            <label className="form-label">
                              <span>Patient's Ethereum Wallet Address <span className="req">*</span></span>
                              {patientAddress && (
                                <span style={{ fontSize: "11px" }}>
                                  {isValidEthereumAddress(patientAddress) ? (
                                    <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "var(--success)" }}><Icons.Check /> Valid</span>
                                  ) : (
                                    <span style={{ color: "var(--danger)" }}>Invalid 0x address</span>
                                  )}
                                </span>
                              )}
                            </label>
                            <input
                              className={`form-control ${
                                patientAddress ? (isValidEthereumAddress(patientAddress) ? "is-valid" : "is-invalid") : ""
                              }`}
                              placeholder="0x..."
                              value={patientAddress}
                              onChange={(e) => setPatientAddress(e.target.value.trim())}
                              required
                            />
                          </div>

                          <div className="form-group">
                            <label className="form-label"><span>Assign Doctor <span className="req">*</span></span></label>
                            <select className="form-control" value={connectionDoctorWallet} onChange={(e) => setConnectionDoctorWallet(e.target.value)} required>
                              <option value="">Select doctor</option>
                              {doctors.map((doctor, index) => <option key={`${doctor.wallet}-${index}`} value={doctor.wallet}>{doctor.name} — {doctor.specialty}</option>)}
                            </select>
                          </div>

                          <div className="form-group">
                            <label className="form-label">
                              <span>Department or Admission Note (Local Record)</span>
                            </label>
                            <input
                              className="form-control"
                              placeholder="e.g., Cardiology Outpatient Intake, Room 304"
                              value={patientNote}
                              onChange={(e) => setPatientNote(e.target.value)}
                            />
                            <div className="form-hint">
                              Helps your medical administration team identify the patient connection in the HIS audit log.
                            </div>
                          </div>

                          <button
                            type="submit"
                            className="btn-primary"
                            disabled={loading || !isValidEthereumAddress(patientAddress) || !connectionDoctorWallet}
                          >
                            {loading ? "Sending On-Chain Request..." : "Send Connection Request"}
                          </button>
                        </form>
                      </div>
                    </div>

                    {/* Right Column: Live Status Verifier */}
                    <div className="panel-card">
                      <div className="panel-header">
                        <div className="panel-title-group">
                          <h3>On-Chain Connection Verifier</h3>
                          <p>Check if a patient has approved access for {hospitalName}</p>
                        </div>
                      </div>
                      <div className="panel-body">
                        <div className="form-group">
                          <label className="form-label">
                            <span>Check Patient Wallet Address</span>
                          </label>
                          <div style={{ display: "flex", gap: "8px" }}>
                            <input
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
                            {verifierResult.status === "approved" ? (
                              <>
                                <span style={{ fontSize: "18px" }}>✅</span>
                                <div>
                                  <strong>Connection Approved & Active</strong>
                                  <div style={{ fontSize: "11px", fontWeight: "normal" }}>
                                    Patient {shortenAddress(verifierResult.address)} has confirmed authorization on-chain.
                                  </div>
                                </div>
                              </>
                            ) : (
                              <>
                                <span style={{ display: "inline-flex" }}><Icons.Clock /></span>
                                <div>
                                  <strong>Pending Patient Approval</strong>
                                  <div style={{ fontSize: "11px", fontWeight: "normal" }}>
                                    Patient {shortenAddress(verifierResult.address)} has not yet approved this hospital connection.
                                  </div>
                                </div>
                              </>
                            )}
                          </div>
                        )}

                        <div className="verifier-box">
                          <div style={{ fontSize: "12px", color: "var(--text-secondary)", lineHeight: 1.5 }}>
                            💡 <strong>Tip for Testing:</strong>
                            <br />
                            Patients approve connections inside the MedChain patient DApp (`health-dapp`).
                            Once approved, `hospitalConnections(patient, hospitalAdmin)` evaluates to `true` on Sepolia.
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Connected Patients History Table */}
                  <div className="panel-card" style={{ marginTop: "24px" }}>
                    <div className="panel-header">
                      <div className="panel-title-group">
                        <h3>Connection Requests & History ({connectionsList.length})</h3>
                        <p>Tracked patient invitations initiated from this hospital station</p>
                      </div>
                      {connectionsList.length > 0 && (
                        <button
                          className="panel-action-btn"
                          onClick={() => {
                            connectionsList.forEach((c) => checkPatientConnectionStatus(c.address));
                          }}
                        >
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
                          <p>Send a connection request to a patient's Ethereum wallet to initiate EHR authorization.</p>
                        </div>
                      ) : (
                        <div className="data-table-wrapper">
                          <table className="his-table">
                            <thead>
                              <tr>
                                <th>Patient Wallet</th>
                                <th>Intake / Note</th>
                                <th>Requested At</th>
                                <th>Authorization Status</th>
                                <th>Actions</th>
                              </tr>
                            </thead>
                            <tbody>
                              {connectionsList.map((conn, idx) => (
                                <tr key={idx}>
                                  <td>
                                    <span className="wallet-badge-code">
                                      <code>{shortenAddress(conn.address, 8, 6)}</code>
                                      <button onClick={() => handleCopy(conn.address, `conn-${idx}`)} title="Copy address">
                                        {copiedKey === `conn-${idx}` ? <Icons.Check /> : <Icons.Copy />}
                                      </button>
                                      <a
                                        href={getExplorerUrl(conn.address, "address")}
                                        target="_blank"
                                        rel="noreferrer"
                                        title="View on Etherscan"
                                      >
                                        <Icons.ExternalLink />
                                      </a>
                                    </span>
                                  </td>
                                  <td>{conn.note || "General Intake"}</td>
                                  <td style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                                    {conn.timestamp ? new Date(conn.timestamp).toLocaleDateString() : "Recent"}
                                  </td>
                                  <td>
                                    {conn.isApproved ? (
                                      <span className="status-pill-active">
                                        <span className="pulse-dot"></span>
                                        <span>Authorized</span>
                                      </span>
                                    ) : (
                                      <span
                                        className="specialty-badge"
                                        style={{ background: "#fffbeb", color: "#92400e", borderColor: "#fde68a" }}
                                      >
                                        Pending Consent
                                      </span>
                                    )}
                                  </td>
                                  <td>
                                    <button
                                      className="btn-secondary"
                                      style={{ padding: "4px 10px", fontSize: "11px" }}
                                      onClick={() => checkPatientConnectionStatus(conn.address)}
                                    >
                                      Verify Live
                                    </button>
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
      </div>
    </div>
  );
}
