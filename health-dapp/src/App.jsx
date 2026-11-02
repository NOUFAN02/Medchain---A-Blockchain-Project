import { useEffect, useRef, useState } from "react";
import { ethers } from "ethers";
import { CONTRACT_ABI, CONTRACT_ADDRESS, PINATA_GATEWAY, SEPOLIA_CHAIN_ID } from "./config";
import {
  decryptFile,
  decryptFileWithPassword,
  downloadDecryptedFile,
  encryptFile,
  getOrCreateDoctorIdentity,
  unwrapFileKeyForDoctor,
  wrapFileKeyForDoctor,
  unlockFileKey,
} from "./fileCrypto";
import { SecureViewer } from "./SecureViewer";
import { CenterNotification } from "./CenterNotification";
import "./App.css";

const emptyStatus = { type: "", msg: "" };

function UIIcon({ name, size = 18 }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" };
  if (name === "overview") return <svg {...common}><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="4" rx="2"/><rect x="14" y="11" width="7" height="10" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/></svg>;
  if (name === "access") return <svg {...common}><rect x="4" y="5" width="16" height="14" rx="3"/><path d="M8 9h8M8 13h5"/><path d="M17 17l3 3"/></svg>;
  if (name === "hospitals") return <svg {...common}><path d="M3 21h18M5 21V7l7-4 7 4v14"/><path d="M9 21v-4h6v4M9 10h.01M15 10h.01M12 7v6"/></svg>;
  if (name === "audit") return <svg {...common}><path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3" cy="6" r="1"/><circle cx="3" cy="12" r="1"/><circle cx="3" cy="18" r="1"/></svg>;
  if (name === "doctor") return <svg {...common}><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2M18 8v4M16 10h4"/></svg>;
  if (name === "lab") return <svg {...common}><path d="M9 3h6M10 3v5l-5 9a3 3 0 0 0 2.6 4h8.8A3 3 0 0 0 19 17l-5-9V3"/><path d="M7.5 15h9"/></svg>;
  if (name === "upload") return <svg {...common}><path d="M12 16V4M7 9l5-5 5 5"/><path d="M5 20h14"/></svg>;
  if (name === "shield") return <svg {...common}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>;
  if (name === "records") return <svg {...common}><path d="M6 3h9l3 3v15H6z"/><path d="M15 3v4h4M9 12h6M9 16h6"/></svg>;
  if (name === "link") return <svg {...common}><path d="M10 13a5 5 0 0 0 7.54.54l2-2a5 5 0 0 0-7.07-7.07l-1.15 1.15"/><path d="M14 11a5 5 0 0 0-7.54-.54l-2 2A5 5 0 0 0 11.53 19.53l1.15-1.15"/></svg>;
  if (name === "user") return <svg {...common}><circle cx="12" cy="7" r="4"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></svg>;
  if (name === "download") return <svg {...common}><path d="M12 4v12M7 11l5 5 5-5"/><path d="M5 20h14"/></svg>;
  if (name === "lock") return <svg {...common}><rect x="4" y="10" width="16" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>;
  if (name === "block") return <svg {...common}><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg>;
  if (name === "close") return <svg {...common}><path d="M18 6L6 18M6 6l12 12"/></svg>;
  if (name === "arrow") return <svg {...common}><path d="M5 12h14M13 6l6 6-6 6"/></svg>;
  if (name === "external") return <svg {...common}><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 13v6H5V6h6"/></svg>;
  if (name === "file") return <svg {...common}><path d="M6 3h9l3 3v15H6z"/><path d="M15 3v4h4M9 12h6M9 16h6"/></svg>;
  return <svg {...common}><circle cx="12" cy="12" r="9"/></svg>;
}

function getNowIso() {
  return new Date().toISOString();
}

function getNowTimestamp() {
  return Date.now();
}

function getAccountDesignation(wallet) {
  if (!wallet) return "";
  try {
    const mappings = JSON.parse(window.localStorage.getItem("medchainAccountDesignations") || "{}");
    return mappings[wallet.toLowerCase()] || "";
  } catch {
    return "";
  }
}

function saveAccountDesignation(wallet, designation) {
  if (!wallet || !designation) return;
  try {
    const mappings = JSON.parse(window.localStorage.getItem("medchainAccountDesignations") || "{}");
    mappings[wallet.toLowerCase()] = designation;
    window.localStorage.setItem("medchainAccountDesignations", JSON.stringify(mappings));
    window.localStorage.setItem("medchainDesignation", designation);
  } catch {
    window.localStorage.setItem("medchainDesignation", designation);
  }
}

function getRecordConditions(wallet) {
  if (!wallet) return {};
  try {
    const mappings = JSON.parse(window.localStorage.getItem("medchainRecordConditions") || "{}");
    return mappings[wallet.toLowerCase()] || {};
  } catch {
    return {};
  }
}

function saveRecordCondition(wallet, cid, condition) {
  if (!wallet || !cid || !condition) return;
  try {
    const mappings = JSON.parse(window.localStorage.getItem("medchainRecordConditions") || "{}");
    const walletConditions = mappings[wallet.toLowerCase()] || {};
    walletConditions[cid] = condition;
    mappings[wallet.toLowerCase()] = walletConditions;
    window.localStorage.setItem("medchainRecordConditions", JSON.stringify(mappings));
  } catch {
    // Browser storage may be unavailable in restricted contexts.
  }
}

const HMS_API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000";

const navigation = [
  { id: "overview", label: "Overview", icon: "◫", patientOnly: true },
  { id: "access", label: "Consultation sharing", icon: "⌘", patientOnly: true },
  { id: "hospitals", label: "Hospitals & Doctors", icon: "🏥", patientOnly: true }, // NEW
  { id: "audit", label: "Audit trail", icon: "≋", patientOnly: true },
  { id: "doctor", label: "Doctor workspace", icon: "◉", doctorOnly: true },
  { id: "lab", label: "Lab workspace", icon: "⊕", labOnly: true },
];

function friendlyError(error) {
  const message = error?.shortMessage || error?.reason || error?.message || "An unexpected error occurred.";

  if (message.includes("deferred error during ABI decoding")) {
    return "The deployed contract does not match the current MedChain ABI. Deploy the replacement contract from contracts/MedChain.sol and update VITE_CONTRACT_ADDRESS before retrying.";
  }

  if (message.includes("execution reverted") && message.includes("No write access")) {
    return "The connected wallet is not authorized for this contract call. Use the patient wallet or grant the required write access first.";
  }

  if (message.includes("Access expired")) {
    return "This record grant has expired. Ask the patient to grant access again for this file.";
  }

  if (message.includes("Access revoked")) {
    return "This record grant was revoked by the patient.";
  }

  if (message.includes("No record access") || message.includes("Record grant not found")) {
    return "No active record grant was found for this wallet, patient, and file. Confirm the patient wallet and grant the doctor access again.";
  }

  return message;
}

function App() {
  const [account, setAccount] = useState("");
  const [selectedDesignation, setSelectedDesignation] = useState(() => {
    const saved = window.localStorage.getItem("medchainDesignation");
    return ["patient", "doctor", "lab"].includes(saved) ? saved : "";
  });
  const [role, setRole] = useState("none");
  const [activeTab, setActiveTab] = useState("overview");
  const [networkOkay, setNetworkOkay] = useState(false);
  const [myRecordCID, setMyRecordCID] = useState("");
  const [patientUploadFile, setPatientUploadFile] = useState(null);
  const [patientUploadPassword, setPatientUploadPassword] = useState("");
  const [patientUploadCondition, setPatientUploadCondition] = useState("");
  const [pendingPatientRecord, setPendingPatientRecord] = useState(null);
  const [patientToView, setPatientToView] = useState("");
  const [results, setResults] = useState([]);
  const [keyEntries, setKeyEntries] = useState([]);
  const [logs, setLogs] = useState([]);
  const [recordConditions, setRecordConditions] = useState({});
  const [selectedRecordCids, setSelectedRecordCids] = useState([]);
  const [status, setStatus] = useState(emptyStatus);
  const [loading, setLoading] = useState(false);
  const [labResultType, setLabResultType] = useState("");
  const [labFile, setLabFile] = useState(null);
  const [decryptingCid, setDecryptingCid] = useState("");
  const [doctorKeyRegistered, setDoctorKeyRegistered] = useState(false);
  const [grantDoctorAddress, setGrantDoctorAddress] = useState("");
  const [grantDurationDays, setGrantDurationDays] = useState("7");
  const [authorizedPatientAddress, setAuthorizedPatientAddress] = useState("");
  const [viewerDoc, setViewerDoc] = useState(null);
  const viewerDocRef = useRef(null);
  const latestAccountRef = useRef("");
  const [centerNotification, setCenterNotification] = useState(null);
  const notificationTimerRef = useRef(null);

  // Hospital State
  const [pendingHospitals, setPendingHospitals] = useState([]);
  const [approvedHospitals, setApprovedHospitals] = useState([]);
  const [patientCopies, setPatientCopies] = useState([]);
  const [selectedHospitalAddress, setSelectedHospitalAddress] = useState("");
  const [hospitalDoctors, setHospitalDoctors] = useState([]);
  const autoLoadPatientRef = useRef(false);
  const autoOpenRecordRef = useRef(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("role") === "doctor") {
      setSelectedDesignation("doctor");
      setActiveTab("consultation-sharing");
      window.localStorage.setItem("medchainDesignation", "doctor");
    }
    if (params.get("secureRecord") === "1") {
      document.body.classList.add("secure-record-embed");
    }
    const patientParam = params.get("patient")?.trim();
    if (patientParam && ethers.isAddress(patientParam)) {
      setAuthorizedPatientAddress(patientParam);
    }
  }, []);

  useEffect(() => {
    const patientParam = new URLSearchParams(window.location.search).get("patient")?.trim();
    if (role === "doctor" && account && patientParam && !autoLoadPatientRef.current) {
      autoLoadPatientRef.current = true;
      loadAuthorizedPatientRecords(patientParam);
    }
  }, [role, account]);

  useEffect(() => {
    viewerDocRef.current = viewerDoc;
  }, [viewerDoc]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const secureCid = params.get("cid")?.trim();
    if (params.get("secureRecord") !== "1" || !secureCid || role !== "doctor" || !account || autoOpenRecordRef.current) return;
    if (!keyEntries.some((entry) => entry.cid === secureCid)) return;
    autoOpenRecordRef.current = true;
    openEncryptedFile(secureCid);
  }, [role, account, keyEntries]);

  function triggerCenterNotification(type, title, message, autoDismissMs = 6000) {
    if (notificationTimerRef.current) {
      clearTimeout(notificationTimerRef.current);
    }
    setCenterNotification({
      type,
      title,
      message,
    });
    if (autoDismissMs > 0) {
      notificationTimerRef.current = setTimeout(() => {
        setCenterNotification(null);
      }, autoDismissMs);
    }
  }

  function dismissCenterNotification() {
    if (notificationTimerRef.current) {
      clearTimeout(notificationTimerRef.current);
    }
    setCenterNotification(null);
  }

  function closeViewer() {
    if (viewerDoc?.objectUrl) {
      URL.revokeObjectURL(viewerDoc.objectUrl);
    }
    setViewerDoc(null);
  }

  function handleViewerDownload() {
    if (!viewerDoc || role !== "patient") return;
    downloadDecryptedFile(viewerDoc.blob, viewerDoc.fileName);
    setStatus({ type: "success", msg: "File downloaded to your device." });
    triggerCenterNotification("success", "Download Complete", "Decrypted file saved to your device.");
  }

  function clearDoctorShare() {
    if (viewerDoc?.objectUrl) {
      URL.revokeObjectURL(viewerDoc.objectUrl);
    }
    setViewerDoc(null);
    setResults([]);
    setKeyEntries([]);
    setStatus({
      type: "info",
      msg: "Cleared received keys from this browser session.",
    });
    triggerCenterNotification("info", "Session Keys Cleared", "Cleared received keys from this browser session.");
  }

  async function checkNetwork(provider = new ethers.BrowserProvider(window.ethereum)) {
    const network = await provider.getNetwork();
    const okay = Number(network.chainId) === SEPOLIA_CHAIN_ID;
    setNetworkOkay(okay);
    return okay;
  }

  async function getContract(withSigner = false) {
    if (!window.ethereum) throw new Error("Install MetaMask to use the testnet dashboard.");
    if (!CONTRACT_ADDRESS || !ethers.isAddress(CONTRACT_ADDRESS)) {
      throw new Error("The Sepolia contract address is not configured. Set VITE_CONTRACT_ADDRESS and rebuild.");
    }
    const provider = new ethers.BrowserProvider(window.ethereum);
    if (!(await checkNetwork(provider))) throw new Error("Switch MetaMask to Sepolia to continue.");
    if ((await provider.getCode(CONTRACT_ADDRESS)) === "0x") {
      throw new Error("No contract is deployed at VITE_CONTRACT_ADDRESS on Sepolia. Deploy contracts/MedChain.sol, update .env, and restart Vite.");
    }
    const signerOrProvider = withSigner ? await provider.getSigner() : provider;
    return new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signerOrProvider);
  }

  async function connectWallet() {
    if (!selectedDesignation) {
      setStatus({ type: "error", msg: "Choose Patient, Doctor, or Lab before connecting a wallet." });
      return;
    }
    if (!window.ethereum) {
      setStatus({ type: "error", msg: "MetaMask was not detected. Install it to connect a test wallet." });
      return;
    }
    setStatus(emptyStatus);
    try {
      const provider = new ethers.BrowserProvider(window.ethereum);
      const accounts = await provider.send("eth_requestAccounts", []);
      const wallet = accounts[0] || "";
      setAccount(wallet);
      if (wallet) {
        saveAccountDesignation(wallet, selectedDesignation);
      }
      const okay = await checkNetwork(provider);
      if (!okay) {
        setStatus({ type: "error", msg: "Connected wallet is on the wrong network. Switch to Sepolia." });
        triggerCenterNotification("error", "Wrong Network", "Connected wallet is on the wrong network. Switch MetaMask to Sepolia.");
      } else if (accounts[0]) {
        await detectRole(accounts[0], selectedDesignation);
        triggerCenterNotification("success", "Wallet Connected", `Connected to ${wallet.slice(0, 6)}…${wallet.slice(-4)} as ${selectedDesignation}.`);
      }
    } catch (error) {
      const err = friendlyError(error);
      setStatus({ type: "error", msg: err });
      triggerCenterNotification("error", "Connection Failed", err);
    }
  }

  async function loadLogs(patientAddress = account) {
    if (!patientAddress) return;
    try {
      const contract = await getContract();
      const count = Number(await contract.getLogCount());
      const fetched = [];
      for (let i = Math.max(0, count - 50); i < count; i += 1) {
        const log = await contract.logs(i);
        if (log.patient.toLowerCase() === patientAddress.toLowerCase()) {
          fetched.push({
            patient: log.patient,
            actor: log.actor,
            timestamp: Number(log.timestamp),
            action: log.action,
          });
        }
      }
      if (latestAccountRef.current === patientAddress.toLowerCase()) {
        setLogs(fetched.reverse());
      }
    } catch (error) {
      if (latestAccountRef.current === patientAddress.toLowerCase() && !String(error?.message || "").includes("deferred error during ABI decoding")) {
        setStatus({ type: "error", msg: `Could not load the audit trail: ${friendlyError(error)}` });
      }
    }
  }

  async function loadHospitalRequests(patientAddress = account) {
    if (!patientAddress) return;
    try {
      const contract = await getContract();
      const logCount = Number(await contract.getLogCount());
      const hospitalAddresses = new Map();
      const connectionEvents = new Map();
      const oneDayMs = 24 * 60 * 60 * 1000;

      for (let i = Math.max(0, logCount - 100); i < logCount; i++) {
        const log = await contract.logs(i);
        if (log.patient.toLowerCase() === patientAddress.toLowerCase()) {
          const actorAddress = log.actor.toLowerCase();
          if (["connection_requested", "connection_approved", "connection_revoked"].includes(log.action)) {
            const timestampMs = Number(log.timestamp) * 1000;
            const current = connectionEvents.get(actorAddress);
            if (!current || timestampMs >= current.timestampMs) {
              connectionEvents.set(actorAddress, { address: log.actor, action: log.action, timestampMs });
            }
          }
          if (log.action === "connection_requested") hospitalAddresses.set(log.actor.toLowerCase(), log.actor);
          if (log.action === "connection_revoked") hospitalAddresses.delete(log.actor.toLowerCase());
        }
      }

      const pending = [];
      const approved = [];
      for (const event of connectionEvents.values()) {
        const address = event.address;
        const localRevokeKey = address ? `medchain_hospital_revoked_${patientAddress.toLowerCase()}_${address.toLowerCase()}` : "";
        if (!address || event.action === "connection_revoked" || (localRevokeKey && window.localStorage.getItem(localRevokeKey) === "true") || Date.now() - event.timestampMs >= oneDayMs) continue;
        const isConnected = await contract.hospitalConnections(patientAddress, address);
        const hospitalData = await contract.hospitals(address);
        if (!hospitalData.isActive) continue;

        if (isConnected) {
          const docAddresses = await contract.getHospitalDoctors(address);
          const doctors = [];
          for (const docAddress of docAddresses) {
            const profile = await contract.doctorProfiles(docAddress);
            if (profile.wallet && profile.wallet !== ethers.ZeroAddress) {
              doctors.push({ name: profile.name, specialty: profile.specialty, wallet: profile.wallet });
            }
          }
          approved.push({ address, name: hospitalData.name, doctors });
        } else {
          pending.push({ address, name: hospitalData.name });
        }
      }

      setPendingHospitals(pending);
      setApprovedHospitals(approved);
      if (approved.length > 0) {
        const firstDoctors = approved[0].doctors;
        setSelectedHospitalAddress(approved[0].address);
        setHospitalDoctors(firstDoctors);
      } else {
        setSelectedHospitalAddress("");
        setHospitalDoctors([]);
      }
    } catch (err) {
      console.error("Error loading hospitals:", err);
      setStatus({ type: "error", msg: `Could not load hospital connections: ${friendlyError(err)}` });
    }
  }

  async function loadPatientCopies(patientAddress = account) {
    if (!patientAddress) return;
    try {
      const response = await fetch(`${HMS_API_URL}/api/hms/patient-copies?patientAddress=${encodeURIComponent(patientAddress)}`);
      const copies = await response.json();
      if (!response.ok) throw new Error(copies.error || "Could not load patient copy notifications.");
      setPatientCopies(Array.isArray(copies) ? copies : []);
      const pendingCount = copies.filter((copy) => copy.status === "Pending patient approval").length;
      if (pendingCount > 0) {
        triggerCenterNotification("info", "Approval required", `${pendingCount} hospital result or prescription copy needs your approval.`);
      }
    } catch (error) {
      console.warn("HMS patient copy service unavailable:", error);
    }
  }

  async function updatePatientCopy(copyId, status, title) {
    try {
      const copy = patientCopies.find((item) => item.id === copyId);
      if (status === "approved") {
        const password = window.prompt("Enter a record password with at least 12 characters to encrypt this approved copy on MedChain.");
        if (password === null) return;
        if (password.length < 12) throw new Error("Record password must contain at least 12 characters.");
        const textFile = new File([copy?.details || title], `${copy?.source || "hms"}-copy.txt`, { type: "text/plain" });
        const encrypted = await encryptFile(textFile, password);
        const cid = await uploadFile(encrypted.blob, `${copy?.source || "hms"}-approved-${getNowTimestamp()}.medchain`);
        const contract = await getContract(true);
        if (!myRecordCID) {
          const createTx = await contract.createRecord(cid);
          await createTx.wait();
          setMyRecordCID(cid);
        }
        const addTx = await contract.addResult(account, cid, copy?.source === "lab" ? "laboratory_result" : "prescription");
        await addTx.wait();
        if (copy?.doctorWallet && ethers.isAddress(copy.doctorWallet)) {
          try {
            const doctorPublicKey = await contract.providerPublicKeys(copy.doctorWallet);
            if (doctorPublicKey !== "0x" && Number(doctorPublicKey.length) === 132) {
              const fileKeyBase64 = await unlockFileKey(encrypted.blob, password);
              const bundle = await wrapFileKeyForDoctor({ patientAddress: account, doctorAddress: copy.doctorWallet, cid, fileKeyBase64, doctorPublicKey: ethers.hexlify(doctorPublicKey) });
              const grantTx = await contract.grantRecordAccess(copy.doctorWallet, cid, bundle, 30 * 86400);
              await grantTx.wait();
            }
          } catch (grantError) {
            console.warn("Approved copy added, but doctor grant could not be created:", grantError);
          }
        }
      }
      const response = await fetch(`${HMS_API_URL}/api/hms/patient-copies/${copyId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
      const updatedCopy = await response.json();
      if (!response.ok) throw new Error(updatedCopy.error || "Could not update the copy approval.");
      setPatientCopies((current) => current.map((item) => item.id === copyId ? updatedCopy : item));
      await detectRole(account, "patient");
      await loadPatientCopies(account);
      setStatus({ type: status === "approved" ? "success" : "info", msg: status === "approved" ? `${title} was encrypted and added to your MedChain record.` : `${title} rejected.` });
      triggerCenterNotification(status === "approved" ? "success" : "info", "Patient Copy Updated", title);
    } catch (error) {
      setStatus({ type: "error", msg: friendlyError(error) });
      triggerCenterNotification("error", "Patient Copy Update Failed", friendlyError(error));
    }
  }

  async function revokeHospitalConnection(hospitalAddress, hospitalName) {
    try {
      const contract = await getContract(true);
      const isConnected = await contract.hospitalConnections(account, hospitalAddress);

      if (isConnected) {
        try {
          const tx = await contract.revokeConnection(hospitalAddress);
          await tx.wait();
        } catch (contractError) {
          console.warn("Contract revoke could not be confirmed; removing the patient-side approval locally.", contractError);
        }
      }

      try { window.localStorage.setItem(`medchain_hospital_revoked_${account.toLowerCase()}_${hospitalAddress.toLowerCase()}`, "true"); } catch {}

      await fetch(`${HMS_API_URL}/api/hms/patients/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientAddress: account, hospitalAddress, approved: false })
      }).catch(() => {});

      setApprovedHospitals((current) => current.filter((hospital) => hospital.address.toLowerCase() !== hospitalAddress.toLowerCase()));
      setSelectedHospitalAddress("");
      setHospitalDoctors([]);
      await loadHospitalRequests();
      setStatus({ type: "success", msg: `Cancelled your connection with ${hospitalName}.` });
      triggerCenterNotification("success", "Hospital Connection Cancelled", `${hospitalName} no longer has your hospital-level approval.`);
    } catch (err) {
      const errorMsg = friendlyError(err);
      setStatus({ type: "error", msg: errorMsg });
      triggerCenterNotification("error", "Cancellation Failed", errorMsg);
    }
  }

  async function detectRole(wallet = account, designation = selectedDesignation) {
    if (!wallet) return;
    latestAccountRef.current = wallet.toLowerCase();
    setLoading(true);
    try {
      if (designation === "doctor" || designation === "lab") {
        if (designation === "doctor") {
          try {
            const contract = await getContract();
            const publicKey = await contract.providerPublicKeys(wallet);
            setDoctorKeyRegistered(publicKey !== "0x" && ethers.hexlify(publicKey).length === 132);
          } catch {
            setDoctorKeyRegistered(false);
          }
        }
        if (latestAccountRef.current === wallet.toLowerCase()) {
          setRole(designation);
          setActiveTab(designation);
        }
        return;
      }
      const contract = await getContract();
      const cid = await contract.recordCID(wallet);
      if (latestAccountRef.current !== wallet.toLowerCase()) return;
      if (cid) {
        let loadedResults = [{ cid, resultType: "Patient record", provider: wallet, timestamp: 0 }];
        try {
          const count = await contract.getResultCount(wallet);
          const resultCountForWallet = Number(count);
          const fetchedResults = await Promise.all(
            Array.from({ length: resultCountForWallet }, (_, index) => contract.getResult(wallet, index)),
          );
          loadedResults = fetchedResults.map((result) => ({
            cid: result[0],
            resultType: result[1],
            provider: result[2],
            timestamp: Number(result[3]),
          }));
          if (!loadedResults.some((result) => result.cid === cid)) {
            loadedResults.unshift({ cid, resultType: "Patient record", provider: wallet, timestamp: 0 });
          }
        } catch (error) {
          if (!String(error?.message || "").includes("deferred error during ABI decoding")) {
            throw error;
          }
        }
        if (latestAccountRef.current === wallet.toLowerCase()) {
          setRole("patient");
          setActiveTab("overview");
          setMyRecordCID(cid);
          setResults(loadedResults);
          setRecordConditions(getRecordConditions(wallet));
          await loadLogs(wallet);
          await loadHospitalRequests(wallet);
          await loadPatientCopies(wallet);
        }
      } else {
        if (latestAccountRef.current === wallet.toLowerCase()) {
          setRole("new_user");
          setActiveTab("overview");
        }
      }
    } catch (error) {
      if (latestAccountRef.current === wallet.toLowerCase()) {
        setStatus({ type: "error", msg: friendlyError(error) });
      }
    } finally {
      if (latestAccountRef.current === wallet.toLowerCase()) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    if (!window.ethereum) return undefined;
    const savedDesignation = window.localStorage.getItem("medchainDesignation");
    if (!["patient", "doctor", "lab"].includes(savedDesignation)) return undefined;

    const provider = new ethers.BrowserProvider(window.ethereum);
    provider.send("eth_accounts", []).then((accounts) => {
      if (!accounts?.[0]) return;
      const wallet = accounts[0];
      const designation = getAccountDesignation(wallet) || savedDesignation;
      setSelectedDesignation(designation);
      setAccount(wallet);
      checkNetwork(provider).then(() => detectRole(wallet, designation));
    }).catch((error) => setStatus({ type: "error", msg: friendlyError(error) }));

    return undefined;
  }, []);

  useEffect(() => {
    if (!window.ethereum) return undefined;
    const handleAccountsChanged = (accounts) => {
      const nextAccount = accounts[0] || "";
      const nextDesignation = getAccountDesignation(nextAccount);
      setStatus(emptyStatus);
      if (!nextAccount || !nextDesignation) {
        setSelectedDesignation(nextDesignation || "");
        setAccount(nextAccount && !nextDesignation ? "" : nextAccount);
        setRole("none");
        if (!nextDesignation && nextAccount) {
          setStatus({ type: "info", msg: "Choose Patient, Doctor, or Lab for this MetaMask account, then connect again." });
        }
      } else {
        setSelectedDesignation(nextDesignation);
        setAccount(nextAccount);
        setRole("none");
      }

      setMyRecordCID("");
      setLogs([]);
      setResults([]);
      setKeyEntries([]);
      if (viewerDocRef.current?.objectUrl) {
        URL.revokeObjectURL(viewerDocRef.current.objectUrl);
      }
      setViewerDoc(null);
      setPatientUploadFile(null);
      setPatientUploadPassword("");
      setPatientUploadCondition("");
      setPendingPatientRecord(null);
      setPatientToView("");
      setSelectedRecordCids([]);
      setRecordConditions(nextAccount ? getRecordConditions(nextAccount) : {});
      if (nextAccount && nextDesignation) detectRole(nextAccount, nextDesignation);
    };
    const handleChainChanged = () => {
      checkNetwork().then((okay) => {
        if (okay && account) detectRole(account, selectedDesignation);
        else setStatus({ type: "error", msg: "Switch MetaMask to Sepolia to use the dashboard." });
      }).catch((error) => setStatus({ type: "error", msg: friendlyError(error) }));
    };
    window.ethereum.on("accountsChanged", handleAccountsChanged);
    window.ethereum.on("chainChanged", handleChainChanged);
    return () => {
      window.ethereum.removeListener("accountsChanged", handleAccountsChanged);
      window.ethereum.removeListener("chainChanged", handleChainChanged);
    };
  }, [account, selectedDesignation]);

  async function uploadFile(file, fileName) {
    const response = await fetch("/api/upload", {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-File-Name": encodeURIComponent(fileName),
      },
      body: file,
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "File upload failed.");
    return payload.cid;
  }

  async function registerDoctorIdentity() {
    setLoading(true);
    try {
      const identity = await getOrCreateDoctorIdentity(account);
      const contract = await getContract(true);
      const tx = await contract.registerProviderPublicKey(ethers.hexlify(identity.publicKey));
      await tx.wait();
      saveAccountDesignation(account, "doctor");
      setSelectedDesignation("doctor");
      setDoctorKeyRegistered(true);
      setStatus({ type: "success", msg: "Doctor encryption identity registered on Sepolia." });
      triggerCenterNotification("success", "Doctor Key Registered", "Your encryption public key was successfully registered on Sepolia.");
    } catch (error) {
      const err = friendlyError(error);
      setStatus({ type: "error", msg: err });
      triggerCenterNotification("error", "Key Registration Failed", err);
    } finally {
      setLoading(false);
    }
  }

  async function grantSelectedRecordAccess() {
    if (selectedRecordCids.length === 0) throw new Error("Select at least one record.");
    if (!ethers.isAddress(grantDoctorAddress)) throw new Error("Enter a valid doctor wallet address.");
    const durationSeconds = Number(grantDurationDays) * 86400;
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 30 * 86400) {
      throw new Error("Access duration must be between 1 and 30 days.");
    }
    setLoading(true);
    try {
      const password = window.prompt("Enter your record password to unlock the selected file keys.");
      if (password === null) return;
      const contract = await getContract(true);
      const doctorPublicKey = await contract.providerPublicKeys(grantDoctorAddress);
      if (doctorPublicKey === "0x" || Number(doctorPublicKey.length) !== 132) {
        throw new Error("This doctor has not registered an encryption public key.");
      }

      for (const cid of selectedRecordCids) {
        const response = await fetch(`https://${PINATA_GATEWAY}/ipfs/${encodeURIComponent(cid)}`);
        if (!response.ok) throw new Error(`IPFS gateway request failed (${response.status}).`);
        const fileKeyBase64 = await unlockFileKey(await response.blob(), password);
        const bundle = await wrapFileKeyForDoctor({
          patientAddress: account,
          doctorAddress: grantDoctorAddress,
          cid,
          fileKeyBase64,
          doctorPublicKey: ethers.hexlify(doctorPublicKey),
        });
        const tx = await contract.grantRecordAccess(
          grantDoctorAddress,
          cid,
          {
            durationSeconds,
            ephemeralPublicKey: ethers.hexlify(bundle.ephemeralPublic),
            encryptedFileKey: ethers.hexlify(bundle.ciphertext),
            iv: ethers.hexlify(bundle.iv),
            salt: ethers.hexlify(bundle.salt),
          },
        );
        await tx.wait();
      }
      setStatus({ type: "success", msg: `Record-level access granted to ${grantDoctorAddress.slice(0, 10)}…${grantDoctorAddress.slice(-8)}.` });
      triggerCenterNotification("success", "Access Granted", `Record-level access granted to ${grantDoctorAddress.slice(0, 10)}…${grantDoctorAddress.slice(-8)} on Sepolia.`);
      await loadLogs();
    } catch (error) {
      const err = friendlyError(error);
      setStatus({ type: "error", msg: err });
      triggerCenterNotification("error", "Grant Access Failed", err);
    } finally {
      setLoading(false);
    }
  }

  async function revokeSelectedRecordAccess() {
    if (!ethers.isAddress(grantDoctorAddress) || selectedRecordCids.length === 0) {
      setStatus({ type: "error", msg: "Enter a doctor wallet and select at least one record." });
      triggerCenterNotification("error", "Missing Information", "Enter a doctor wallet and select at least one record.");
      return;
    }
    setLoading(true);
    try {
      const contract = await getContract(true);
      for (const cid of selectedRecordCids) {
        const tx = await contract.revokeRecordAccess(grantDoctorAddress, cid);
        await tx.wait();
      }
      setStatus({ type: "success", msg: "Selected record grants revoked on Sepolia." });
      triggerCenterNotification("success", "Access Revoked", "Selected record grants were successfully revoked on Sepolia.");
      await loadLogs();
    } catch (error) {
      const err = friendlyError(error);
      setStatus({ type: "error", msg: err });
      triggerCenterNotification("error", "Revocation Failed", err);
    } finally {
      setLoading(false);
    }
  }

  async function loadAuthorizedPatientRecords(patientOverride) {
    const targetPatientAddress = patientOverride?.trim() || authorizedPatientAddress;
    if (!ethers.isAddress(targetPatientAddress)) {
      setStatus({ type: "error", msg: "Enter a valid patient wallet address." });
      return;
    }
    setLoading(true);
    try {
      const contract = await getContract(true);
      const identity = await getOrCreateDoctorIdentity(account);
      const patientCid = await contract.recordCID(targetPatientAddress);
      const count = Number(await contract.getResultCount(targetPatientAddress));
      if (!patientCid && count === 0) {
        setKeyEntries([]);
        setResults([]);
        setStatus({ type: "info", msg: "This patient address has no record on the currently deployed contract. Upload a record as the patient after reconnecting to this contract, then grant access again." });
        return;
      }
      const unlocked = [];
      const cids = [];
      const recordLabels = new Map();
      if (patientCid) cids.push(patientCid);
      
      for (let index = 0; index < count; index += 1) {
        const result = await contract.getResult(targetPatientAddress, index);
        const cid = result[0];
        const resultType = result[1];
        
        if (!cids.includes(cid)) cids.push(cid);
        recordLabels.set(cid, resultType || "Shared record");
      }

      for (const cid of cids) {
        const allowed = await contract.checkRecordAccess(targetPatientAddress, account, cid);
        if (!allowed) {
          try {
            const bundle = await contract.getKeyBundle(targetPatientAddress, cid);
            console.log(`  Bundle exists — expiresAt:`, Number(bundle.expiresAt));
          } catch (debugError) {
            console.log(`  Bundle read failed:`, debugError?.reason || debugError?.shortMessage || debugError?.message);
          }
          continue;
        }
        try {
          const bundle = await contract.getKeyBundle(targetPatientAddress, cid);
          const fileKey = await unwrapFileKeyForDoctor({
            patientAddress: targetPatientAddress,
            doctorAddress: account,
            cid,
            doctorPrivateKey: identity.privateKey,
            ephemeralPublicKey: ethers.getBytes(bundle.ephemeralPublicKey),
            encryptedFileKey: ethers.getBytes(bundle.encryptedFileKey),
            iv: ethers.getBytes(bundle.iv),
            salt: ethers.getBytes(bundle.salt),
          });
          unlocked.push({ cid, key: fileKey, condition: recordLabels.get(cid) || "Shared record", expiresAt: Number(bundle.expiresAt) });
        } catch (bundleError) {
          const bundleMessage = String(bundleError?.shortMessage || bundleError?.reason || bundleError?.message || "");
          if (!/Access expired|Access revoked|Record grant not found/i.test(bundleMessage)) {
            throw bundleError;
          }
        }
      }

      setKeyEntries(unlocked);
      setResults(unlocked.map((entry) => ({
        cid: entry.cid,
        resultType: entry.condition,
        provider: authorizedPatientAddress,
        timestamp: entry.expiresAt,
      })));
      if (unlocked.length === 0) {
        setStatus({ type: "info", msg: `No active record grants were found for patient ${authorizedPatientAddress}. Copy the patient’s full MetaMask address exactly; the address in this field must match the wallet that uploaded and granted the records.` });
        triggerCenterNotification("info", "No Active Records", `No active record grants found for patient ${authorizedPatientAddress.slice(0, 10)}…`);
      } else {
        setStatus({ type: "success", msg: `${unlocked.length} authorized record key${unlocked.length === 1 ? "" : "s"} loaded for this session.` });
        triggerCenterNotification("success", "Records Loaded", `${unlocked.length} authorized record key${unlocked.length === 1 ? "" : "s"} loaded for this session.`);
      }
    } catch (error) {
      if (latestAccountRef.current === account.toLowerCase()) {
        const err = friendlyError(error);
        setStatus({ type: "error", msg: err });
        triggerCenterNotification("error", "Failed to Load Records", err);
      }
    } finally {
      if (latestAccountRef.current === account.toLowerCase()) {
        setLoading(false);
      }
    }
  }

  async function openEncryptedFile(cid) {
    const entry = keyEntries.find((file) => file.cid === cid);
    if (!entry && role !== "patient") {
      setStatus({ type: "error", msg: "The file key is not available in this browser session. Reloading clears session keys." });
      return;
    }
    setDecryptingCid(cid);
    try {
      const password = role === "patient"
        ? window.prompt("Enter your record password to decrypt this file.")
        : null;
      if (role === "patient" && password === null) return;

      if (role === "doctor") {
        setStatus({ type: "info", msg: "Confirm the on-chain access log in MetaMask to proceed with decryption." });
        const contract = await getContract(true);
        const tx = await contract.logRecordAccess(authorizedPatientAddress, cid);
        await tx.wait();
      }

      const response = await fetch(`https://${PINATA_GATEWAY}/ipfs/${encodeURIComponent(cid)}`);
      if (!response.ok) throw new Error(`IPFS gateway request failed (${response.status}).`);
      const encryptedBlob = await response.blob();
      const decrypted = role === "patient"
        ? await decryptFileWithPassword(encryptedBlob, password)
        : await decryptFile(encryptedBlob, entry.key);

      let textContent = null;
      const isText = Boolean(
        decrypted.blob.type?.startsWith("text/") ||
        decrypted.blob.type === "application/json" ||
        /\.(txt|json|csv|md|log)$/i.test(decrypted.fileName || "")
      );
      if (isText) {
        try {
          textContent = await decrypted.blob.text();
        } catch {
          textContent = null;
        }
      }

      if (viewerDoc?.objectUrl) {
        URL.revokeObjectURL(viewerDoc.objectUrl);
      }
      const objectUrl = URL.createObjectURL(decrypted.blob);

      setViewerDoc({
        cid,
        blob: decrypted.blob,
        fileName: decrypted.fileName,
        contentType: decrypted.blob.type || "application/octet-stream",
        size: decrypted.blob.size,
        textContent,
        objectUrl,
        openedAt: getNowIso(),
      });

      const successMsg = role === "doctor"
        ? "File decrypted in memory. Doctor view-only mode active with anti-screenshot protection."
        : "File decrypted locally and opened in secure viewer.";
      setStatus({
        type: "success",
        msg: successMsg,
      });
      triggerCenterNotification("success", "Record Decrypted", successMsg);
    } catch (error) {
      const err = friendlyError(error);
      setStatus({ type: "error", msg: err });
      triggerCenterNotification("error", "Decryption Failed", err);
    } finally {
      setDecryptingCid("");
    }
  }

  async function uploadPatientRecord() {
    if (!pendingPatientRecord && !patientUploadFile) {
      setStatus({ type: "error", msg: "Choose a file to upload." });
      return;
    }
    if (!pendingPatientRecord && !patientUploadCondition.trim()) {
      setStatus({ type: "error", msg: "Enter the condition or record category for this file." });
      return;
    }
    if (!pendingPatientRecord && patientUploadPassword.length < 12) {
      setStatus({ type: "error", msg: "Choose a record password with at least 12 characters." });
      return;
    }
    if (!pendingPatientRecord && (patientUploadFile.size === 0 || patientUploadFile.size > 4.9 * 1024 * 1024)) {
      setStatus({ type: "error", msg: "Choose a non-empty file smaller than 4.9 MB." });
      return;
    }
    let uploadedRecord = pendingPatientRecord;
    let rootCreated = false;
    setLoading(true);
    setStatus({ type: "info", msg: uploadedRecord ? "Retrying on-chain registration for the already encrypted upload." : "Encrypting your file in this browser before upload." });
    try {
      const contract = await getContract(true);
      if (!uploadedRecord) {
        const encryptedRecord = await encryptFile(patientUploadFile, patientUploadPassword);
        const cid = await uploadFile(encryptedRecord.blob, `encrypted-record-${getNowTimestamp()}.medchain`);
        uploadedRecord = {
          cid,
          fileName: encryptedRecord.fileName,
          contentType: encryptedRecord.contentType,
          createdAt: encryptedRecord.createdAt,
          condition: patientUploadCondition.trim(),
        };
        setPendingPatientRecord(uploadedRecord);
        setPatientUploadPassword("");
      }

      const firstRecord = !myRecordCID;
      if (firstRecord) {
        const createTx = await contract.createRecord(uploadedRecord.cid);
        await createTx.wait();
        rootCreated = true;
        setMyRecordCID(uploadedRecord.cid);
        setRole("patient");
        setActiveTab("overview");
      }
      const addResultTx = await contract.addResult(account, uploadedRecord.cid, "patient_record");
      await addResultTx.wait();

      setRecordConditions((conditions) => ({ ...conditions, [uploadedRecord.cid]: uploadedRecord.condition }));
      saveRecordCondition(account, uploadedRecord.cid, uploadedRecord.condition);
      setResults((current) => [
        ...current.filter((result) => result.cid !== uploadedRecord.cid),
        {
          cid: uploadedRecord.cid,
          resultType: "patient_record",
          provider: account,
          timestamp: Math.floor(Date.now() / 1000),
        },
      ]);
      setPendingPatientRecord(null);
      setPatientUploadFile(null);
      setPatientUploadCondition("");
      const fileInput = document.getElementById("patient-upload-file");
      if (fileInput) fileInput.value = "";
      setStatus({ type: "success", msg: "Encrypted patient record uploaded and registered on Sepolia. Its key is held only in this browser session." });
      triggerCenterNotification("success", "Health Data Added", "Encrypted patient record uploaded and registered on Sepolia.");
      await loadLogs();
    } catch (error) {
      if (uploadedRecord) {
        const message = rootCreated || myRecordCID === uploadedRecord.cid
          ? `The encrypted file is saved as your patient record, but its result entry was not registered: ${friendlyError(error)}. Retry registration without uploading the file again.`
          : `The encrypted file is already on IPFS, but the deployed contract rejected patient record creation: ${friendlyError(error)}. A frontend retry cannot change this contract rule. Deploy the patient-self-upload contract and update VITE_CONTRACT_ADDRESS before retrying.`;
        setStatus({ type: "error", msg: message });
        triggerCenterNotification("error", "Upload Incomplete", message);
      } else {
        const err = friendlyError(error);
        setStatus({ type: "error", msg: err });
        triggerCenterNotification("error", "Upload Failed", err);
      }
    } finally {
      setLoading(false);
    }
  }

  const renderHeader = (title, subtitle) => (
    <div className="page-header">
      <div>
        <div className="eyebrow">MEDCHAIN · SEPOLIA DEMO</div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {account && <span className={`network-pill ${networkOkay ? "online" : "offline"}`}><i />{networkOkay ? "Sepolia connected" : "Wrong network"}</span>}
    </div>
  );

  const renderAlert = () => status.msg && (
    <div className={`alert ${status.type}`} role="status">{status.msg}</div>
  );

  const renderPatientUpload = () => (
    <section className="card patient-upload-card">
      <div className="section-heading">
        <div><span className="card-kicker">PATIENT RECORDS</span><h2>Upload health data</h2></div>
        <span className="card-icon icon-teal"><UIIcon name="upload" size={16} /></span>
      </div>
      <p>Choose a file and add a local condition label. The file is encrypted in this browser before upload; only a generic record type is written on-chain.</p>
      <label htmlFor="patient-record-condition">Condition or record category</label>
      <input
        id="patient-record-condition"
        placeholder="e.g. oncology consultation"
        value={patientUploadCondition}
        onChange={(event) => setPatientUploadCondition(event.target.value)}
        disabled={Boolean(pendingPatientRecord)}
        maxLength={80}
      />
      <label htmlFor="patient-record-password">Record password</label>
      <input
        id="patient-record-password"
        type="password"
        autoComplete="new-password"
        placeholder="At least 12 characters"
        value={patientUploadPassword}
        onChange={(event) => setPatientUploadPassword(event.target.value)}
        disabled={Boolean(pendingPatientRecord)}
      />
      <label htmlFor="patient-upload-file">Health data file</label>
      <input
        id="patient-upload-file"
        type="file"
        onChange={(event) => setPatientUploadFile(event.target.files?.[0] || null)}
        disabled={Boolean(pendingPatientRecord)}
      />
      <div className="key-binding-note">
        {pendingPatientRecord
          ? `Encrypted upload ready to register: ${pendingPatientRecord.fileName}`
          : patientUploadFile
            ? `${patientUploadFile.name} · ${(patientUploadFile.size / 1024).toFixed(0)} KB`
            : "Maximum 4.9 MB. Use synthetic data only; IPFS uploads are public."}
      </div>
      <div className="privacy-callout">Synthetic test files only—never upload real health data. Files and password-wrapped keys are encrypted before public IPFS storage. Keep your record password safe; it cannot be recovered.</div>
      <button className="button-primary" type="button" onClick={uploadPatientRecord} disabled={loading || !networkOkay || (!patientUploadFile && !pendingPatientRecord)}>
        {loading ? "Encrypting & uploading…" : pendingPatientRecord ? "Retry on-chain registration" : "Encrypt and upload record"}<span>→</span>
      </button>
    </section>
  );

  const showPatientNavigation = role === "patient";
  const showDoctorNavigation = role === "doctor";
  const showLabNavigation = role === "lab";

  return (
    <div className="dashboard-container">
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="MedChain home">
          <span className="brand-mark">M</span>
          <span><strong>medchain</strong><small>HEALTH DATA PORTAL</small></span>
        </a>
        <div className="workspace-label">WORKSPACE</div>
        {account ? (
          <nav className="navigation" aria-label="Main navigation">
            {navigation.filter((item) => !item.patientOnly || showPatientNavigation)
              .filter((item) => !item.doctorOnly || showDoctorNavigation)
              .filter((item) => !item.labOnly || showLabNavigation)
              .map((item) => (
                <button
                  className={`nav-item ${activeTab === item.id ? "active" : ""}`}
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  type="button"
                >
                  <span className="nav-icon"><UIIcon name={item.id} /></span>{item.label}
                </button>
              ))}
          </nav>
        ) : (
          <div className="sidebar-note">Choose your designation, then connect a Sepolia test wallet.</div>
        )}
        <div className="sidebar-bottom">
          <div className="demo-note">
            <span className="demo-note-icon">!</span>
            <div><strong>Demo environment</strong><p>Use synthetic data only. IPFS uploads are public and permanent.</p></div>
          </div>
          {account ? (
            <div className="wallet-card">
              <span className="wallet-dot" />
              <div className="wallet-details"><small>CONNECTED WALLET</small><strong>{account.slice(0, 6)}…{account.slice(-4)}</strong></div>
              <button className="disconnect-button" type="button" title="Disconnect wallet" onClick={() => {
                if (viewerDoc?.objectUrl) {
                  URL.revokeObjectURL(viewerDoc.objectUrl);
                }
                setViewerDoc(null);
                setAccount("");
                setRole("none");
                setStatus(emptyStatus);
                setMyRecordCID("");
                setLogs([]);
                setResults([]);
                setKeyEntries([]);
                setPatientUploadPassword("");
                setPatientToView("");
                setSelectedRecordCids([]);
                setRecordConditions({});
              }} aria-label="Close"><UIIcon name="close" size={15} /></button>
            </div>
          ) : (
            <button className="button-primary full-width" type="button" onClick={connectWallet} disabled={!selectedDesignation}>Connect wallet</button>
          )}
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">Workspace <span>/</span> {activeTab === "overview" ? "Overview" : navigation.find((item) => item.id === activeTab)?.label || "Workspace"}</div>
          <div className="topbar-right"><span className="testnet-tag"><span /> TESTNET</span>{account ? <span className="topbar-account">{account.slice(0, 6)}…{account.slice(-4)}</span> : <span className="topbar-account">Choose a designation first</span>}</div>
        </header>
        <div className="content">
          {!account && (
            <section className="welcome-panel">
              <div className="welcome-copy">
                <span className="welcome-kicker">STEP 1 · CHOOSE YOUR DESIGNATION</span>
                <h1>Healthcare data,<br /><em>with you in control.</em></h1>
                <p>Choose your workspace first. After connecting a Sepolia wallet, you will go directly to its dashboard.</p>
                <div className="designation-grid" role="group" aria-label="Choose your designation">
                  {[
                    { id: "patient", title: "Patient", description: "Manage your records" },
                    { id: "doctor", title: "Doctor", description: "Find a patient" },
                    { id: "lab", title: "Lab", description: "Prepare results" },
                  ].map((designation) => (
                    <button
                      className={`designation-choice ${selectedDesignation === designation.id ? "selected" : ""}`}
                      type="button"
                      key={designation.id}
                      aria-pressed={selectedDesignation === designation.id}
                      onClick={() => {
                        setSelectedDesignation(designation.id);
                        window.localStorage.setItem("medchainDesignation", designation.id);
                        if (account) saveAccountDesignation(account, designation.id);
                        setStatus(emptyStatus);
                      }}
                    >
                      <strong>{designation.title}</strong><span>{designation.description}</span>
                    </button>
                  ))}
                </div>
                <button className="button-primary" type="button" onClick={connectWallet} disabled={!selectedDesignation}>Connect wallet and continue <span>→</span></button>
                <div className="welcome-footnote">Synthetic data only. Blockchain actions consume testnet ETH.</div>
              </div>
              <div className="welcome-visual" aria-hidden="true">
                <div className="visual-orbit orbit-one" /><div className="visual-orbit orbit-two" />
                <div className="visual-card"><div className="visual-card-top"><span className="visual-shield"><UIIcon name="shield" size={17} /></span><span>DEMO RECORD</span></div><div className="visual-line long" /><div className="visual-line" /><div className="visual-card-bottom"><span className="visual-dot" /> On-chain permissions</div></div>
                <div className="visual-lock">⌑</div>
              </div>
              <div className="welcome-disclaimer"><strong>Privacy notice</strong><span>Data uploaded to public IPFS and blockchain transactions may be visible and permanent. Do not upload real names, medical records, or other sensitive information.</span></div>
            </section>
          )}

          {account && (
            <>
              {renderAlert()}
              {!networkOkay && <div className="network-warning"><strong>Wrong network.</strong> Switch MetaMask to Sepolia before using the dashboard.</div>}
              {role === "new_user" && activeTab === "overview" && (
                <>
                  {renderHeader("Patient workspace", "Upload and organize health records by condition.")}
                  {renderPatientUpload()}
                </>
              )}

              {role === "patient" && activeTab === "overview" && (
                <>
                  {renderHeader("Good to see you", "Here is the status of your synthetic testnet identity.")}
                  <div className="stats-grid">
                    <div className="stat-card"><div className="stat-top"><span>PATIENT IDENTITY</span><span className="stat-icon teal"><UIIcon name="shield" size={15} /></span></div><strong className="stat-value">{myRecordCID ? "Active" : "—"}</strong><span className="stat-foot">Wallet record on Sepolia</span></div>
                    <div className="stat-card"><div className="stat-top"><span>HEALTH RECORDS</span><span className="stat-icon blue"><UIIcon name="records" size={15} /></span></div><strong className="stat-value">{results.length}</strong><span className="stat-foot">Encrypted files in your wallet</span></div>
                    <div className="stat-card"><div className="stat-top"><span>AUDIT EVENTS</span><span className="stat-icon amber"><UIIcon name="audit" size={15} /></span></div><strong className="stat-value">{logs.length}</strong><span className="stat-foot">Recent matching events</span></div>
                  </div>
                  <div className="dashboard-columns patient-dashboard-columns">
                    {renderPatientUpload()}
                    <section className="card activity-card">
                      <div className="section-heading"><div><span className="card-kicker">TRANSPARENCY</span><h2>Recent activity</h2></div><button className="text-button" type="button" onClick={() => setActiveTab("audit")}>View all →</button></div>
                      {logs.length ? (
                        <div className="activity-list">{logs.slice(0, 4).map((log, index) => (
                          <div className="activity-item" key={`${log.timestamp}-${index}`}><span className="activity-marker"><UIIcon name="external" size={14} /></span><div><strong>{log.action.replaceAll("_", " ")}</strong><span>{log.actor.slice(0, 8)}…{log.actor.slice(-5)}</span></div><time>{new Date(log.timestamp * 1000).toLocaleDateString()}</time></div>
                        ))}</div>
                      ) : <div className="empty-state">No recent events associated with this demo identity.</div>}
                    </section>
                  </div>
                  {results.length > 0 && (
                    <section className="card owned-files-card">
                      <div className="section-heading"><div><span className="card-kicker">ENCRYPTED CONTENT</span><h2>Your health records</h2></div><span className="status-tag">{results.length} FILES</span></div>
                      <div className="result-list">{results.map((result) => (
                        <div className="result-row" key={result.cid}>
                          <div><strong>{(recordConditions[result.cid] || result.resultType).replaceAll("_", " ")}</strong><small>{result.timestamp ? `Added ${new Date(result.timestamp * 1000).toLocaleDateString()} · ` : ""}public ciphertext</small></div>
                          <button className="text-button" type="button" onClick={() => openEncryptedFile(result.cid)} disabled={decryptingCid === result.cid}>{decryptingCid === result.cid ? "Decrypting…" : "Decrypt & view"}</button>
                        </div>
                      ))}</div>
                    </section>
                  )}
                </>
              )}

              {role === "patient" && activeTab === "access" && (
                <>
                  {renderHeader("Share selected records", "Choose the specific encrypted files to share with a doctor.")}
                  <div className="provider-notice"><strong>Patient-approved, file-scoped sharing.</strong> Selected records are shared in Doctor View-Only Mode. Direct file downloads are disabled and anti-screenshot protections are enforced to safeguard patient privacy.</div>
                  <section className="card permission-card consultation-card">
                    <div className="section-heading"><div><span className="card-kicker">PATIENT-CONTROLLED SELECTION</span><h2>Select records to share</h2></div><span className="card-icon icon-teal"><UIIcon name="records" size={17} /></span></div>
                    <p>Select only the records relevant to this visit. Condition labels are stored in this browser and are not sent to the contract.</p>
                    <div className="consultation-records">
                      <strong>Available encrypted records</strong>
                      {results.length ? results.map((result) => (
                        <div className="consultation-record" key={result.cid}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${result.resultType} to share`}
                            checked={selectedRecordCids.includes(result.cid)}
                            onChange={(event) => {
                              setSelectedRecordCids((selected) => event.target.checked
                                ? [...selected, result.cid]
                                : selected.filter((cid) => cid !== result.cid));
                            }}
                          />
                          <span><strong>{(recordConditions[result.cid] || result.resultType).replaceAll("_", " ")}</strong><small>{result.timestamp ? `Added ${new Date(result.timestamp * 1000).toLocaleDateString()} · ` : ""}encrypted file</small></span>
                          <input
                            className="condition-input"
                            type="text"
                            aria-label={`Local label for ${result.resultType}`}
                            placeholder="Local condition label"
                            value={recordConditions[result.cid] ?? ""}
                            onChange={(event) => {
                              setRecordConditions((conditions) => ({ ...conditions, [result.cid]: event.target.value }));
                              saveRecordCondition(account, result.cid, event.target.value);
                            }}
                          />
                        </div>
                      )) : <div className="empty-state">No individual result records are available to select yet.</div>}
                    </div>
                    <div className="share-session-panel">
                      <strong>Grant file-scoped on-chain access</strong>
                      <p>Enter the doctor’s verified wallet address. The doctor must first register an encryption public key. Independently confirm the wallet belongs to the intended provider.</p>
                      <label htmlFor="grant-doctor-address">Doctor wallet address</label>
                      <input id="grant-doctor-address" value={grantDoctorAddress} onChange={(event) => setGrantDoctorAddress(event.target.value.trim())} placeholder="0x…" autoComplete="off" />
                      <label htmlFor="grant-duration-days">Access duration (days)</label>
                      <input id="grant-duration-days" type="number" min="1" max="30" value={grantDurationDays} onChange={(event) => setGrantDurationDays(event.target.value)} />
                      <button className="button-primary" type="button" onClick={grantSelectedRecordAccess} disabled={loading || selectedRecordCids.length === 0}>Grant selected-record access<span>→</span></button>
                      <button className="button-secondary" type="button" onClick={revokeSelectedRecordAccess} disabled={loading || selectedRecordCids.length === 0}>Revoke selected grants</button>
                    </div>
                  </section>
                </>
              )}

              {/* NEW HOSPITAL TAB */}
              {role === "patient" && activeTab === "hospitals" && (
                <>
                  {renderHeader("Hospitals & Providers", "Manage your hospital connections and find doctors by name.")}
                  
                  {pendingHospitals.length > 0 && (
                    <div className="card" style={{ borderLeft: "4px solid #f59e0b", marginBottom: "20px", padding: "20px" }}>
                      <h2 style={{ marginTop: 0, color: "#d97706" }}>Pending Hospital Requests</h2>
                      <p style={{ color: "#64748b", fontSize: "14px" }}>These hospitals have requested access to your record network.</p>
                      <div style={{ marginTop: "15px" }}>
                        {pendingHospitals.map((h) => (
                          <div key={h.address} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #eee" }}>
                            <strong style={{ fontSize: "16px" }}>{h.name}</strong>
                            <button 
                              className="button-primary" 
                              onClick={async () => {
                                try {
                                  const contract = await getContract(true);
                                  const tx = await contract.approveConnection(h.address);
                                  await tx.wait();
                                  try { window.localStorage.removeItem(`medchain_hospital_revoked_${account.toLowerCase()}_${h.address.toLowerCase()}`); } catch {}
                                  await fetch(`${HMS_API_URL}/api/hms/patients/status`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ patientAddress: account, hospitalAddress: h.address, approved: true }) }).catch(() => {});
                                  setStatus({ type: "success", msg: `Connected to ${h.name}` });
                                  triggerCenterNotification("success", "Hospital Connected", `You are now connected to ${h.name}`);
                                  await loadHospitalRequests();
                                  await loadPatientCopies();
                                } catch (err) {
                                  const errorMsg = friendlyError(err);
                                  setStatus({ type: "error", msg: errorMsg });
                                  triggerCenterNotification("error", "Connection Failed", errorMsg);
                                }
                              }}
                            >
                              Approve Connection
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <section className="card" style={{ padding: "20px", marginBottom: "20px", borderLeft: "4px solid #0ea5e9" }}>
                    <h2 style={{ marginTop: 0 }}>Prescription & Lab Copy Approvals</h2>
                    <p style={{ color: "#64748b", fontSize: "14px" }}>Approve a hospital copy before it is added to your patient data.</p>
                    {patientCopies.filter((copy) => copy.status === "Pending patient approval").length > 0 ? patientCopies.filter((copy) => copy.status === "Pending patient approval").map((copy) => (
                      <div key={copy.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", padding: "12px 0", borderBottom: "1px solid #eee" }}>
                        <div><strong>{copy.title}</strong><div style={{ fontSize: "12px", color: "#64748b" }}>{copy.details}</div>{copy.resultFile?.url && <a href={`${HMS_API_URL}${copy.resultFile.url}`} target="_blank" rel="noreferrer" style={{ fontSize: "12px" }}>View laboratory result: {copy.resultFile.fileName}</a>}</div>
                        <div style={{ display: "flex", gap: "8px" }}><button className="button-primary" onClick={() => updatePatientCopy(copy.id, "approved", copy.title)}>Approve & Add</button><button className="button-secondary" onClick={() => updatePatientCopy(copy.id, "rejected", copy.title)}>Reject</button></div>
                      </div>
                    )) : <div className="empty-state">No pending hospital copies.</div>}
                    {patientCopies.filter((copy) => copy.status === "Approved").length > 0 && (
                      <div style={{ marginTop: "16px", fontSize: "13px", color: "#047857" }}><strong>{patientCopies.filter((copy) => copy.status === "Approved").length}</strong> approved copy/copies are saved in your patient copy history.</div>
                    )}
                  </section>

                  <section className="card" style={{ padding: "20px", marginBottom: "20px" }}>
                    <h2 style={{ marginTop: 0 }}>Approved Hospitals</h2>
                    <p style={{ color: "#64748b", fontSize: "14px" }}>Hospital details and doctors load automatically after approval. You can cancel approval at any time.</p>
                    {approvedHospitals.length > 0 ? approvedHospitals.map((hospital) => (
                      <div key={hospital.address} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", padding: "14px 0", borderBottom: "1px solid #eee" }}>
                        <button
                          type="button"
                          className={selectedHospitalAddress.toLowerCase() === hospital.address.toLowerCase() ? "button-primary" : "button-secondary"}
                          onClick={() => { setSelectedHospitalAddress(hospital.address); setHospitalDoctors(hospital.doctors); }}
                          style={{ textAlign: "left", flex: 1 }}
                        >
                          <strong>{hospital.name}</strong>
                          <div style={{ fontSize: "12px", opacity: 0.75 }}>{hospital.doctors.length} registered doctor(s)</div>
                        </button>
                        <button
                          type="button"
                          className="button-secondary"
                          onClick={() => revokeHospitalConnection(hospital.address, hospital.name)}
                          disabled={loading}
                          style={{ color: "#b91c1c", borderColor: "#fecaca" }}
                        >
                          Cancel Approval
                        </button>
                      </div>
                    )) : <div className="empty-state" style={{ marginTop: "12px" }}>No approved hospitals yet.</div>}
                  </section>

                  <section className="card" style={{ padding: "20px" }}>
                    <h2 style={{ marginTop: 0 }}>Find a Doctor</h2>
                    {approvedHospitals.length > 0 && (
                      <div style={{ display: "flex", gap: "10px", marginTop: "15px" }}>
                        <select
                          value={selectedHospitalAddress}
                          onChange={(event) => {
                            const selected = approvedHospitals.find((hospital) => hospital.address.toLowerCase() === event.target.value.toLowerCase());
                            setSelectedHospitalAddress(event.target.value);
                            setHospitalDoctors(selected?.doctors || []);
                          }}
                          style={{ flex: 1, padding: "10px", borderRadius: "6px", border: "1px solid #ccc" }}
                        >
                          {approvedHospitals.map((hospital) => <option key={hospital.address} value={hospital.address}>{hospital.name}</option>)}
                        </select>
                      </div>
                    )}

                    {hospitalDoctors.length > 0 && (
                      <div style={{ marginTop: "25px" }}>
                        <h3 style={{ borderBottom: "1px solid #eee", paddingBottom: "10px" }}>Available Providers</h3>
                        <table style={{ width: "100%", textAlign: "left", borderCollapse: "collapse", marginTop: "10px" }}>
                          <thead>
                            <tr style={{ background: "#f8fafc" }}>
                              <th style={{ padding: "12px", color: "#64748b" }}>Name</th>
                              <th style={{ padding: "12px", color: "#64748b" }}>Specialty</th>
                              <th style={{ padding: "12px", color: "#64748b" }}>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {hospitalDoctors.map((doc, i) => (
                              <tr key={i} style={{ borderBottom: "1px solid #eee" }}>
                                <td style={{ padding: "12px", fontWeight: "bold" }}>{doc.name}</td>
                                <td style={{ padding: "12px", color: "#475569" }}>{doc.specialty}</td>
                                <td style={{ padding: "12px" }}>
                                  <button 
                                    className="button-primary" 
                                    style={{ padding: "6px 12px", fontSize: "12px" }}
                                    onClick={() => {
                                      setGrantDoctorAddress(doc.wallet);
                                      setActiveTab("access"); 
                                      setStatus({ type: "info", msg: `Doctor ${doc.name} selected. Choose records below to grant access.` });
                                      triggerCenterNotification("info", "Doctor Selected", `Proceeding to share records with ${doc.name}.`);
                                    }}
                                  >
                                    Select for Sharing
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                </>
              )}

              {role === "patient" && activeTab === "audit" && (
                <>
                  {renderHeader("Audit trail", "Recent on-chain events associated with your demo identity.")}
                  <section className="card table-card">
                    <div className="section-heading"><div><span className="card-kicker">IMMUTABLE EVENT LOG</span><h2>Permission and access events</h2></div><span className="status-tag">{logs.length} EVENTS</span></div>
                    <div className="table-scroll"><table className="data-table"><thead><tr><th>Action</th><th>Actor wallet</th><th>Timestamp</th></tr></thead>
                      <tbody>{logs.length === 0 ? <tr><td colSpan="3"><div className="empty-state">No activity recorded for this identity yet.</div></td></tr> : logs.map((log, index) => (
                        <tr key={`${log.timestamp}-${index}`}><td><span className="action-pill">{log.action.replaceAll("_", " ")}</span></td><td><code>{log.actor.slice(0, 10)}…{log.actor.slice(-8)}</code></td><td>{new Date(log.timestamp * 1000).toLocaleString()}</td></tr>
                      ))}</tbody></table></div>
                  </section>
                </>
              )}

              {role === "doctor" && activeTab === "doctor" && (
                <>
                  {renderHeader("Doctor workspace", "Access and decrypt files the patient granted to this wallet.")}
                  <section className="card provider-card doctor-share-card">
                    <div className="section-heading"><div><span className="card-kicker">CONTRACT-AUTHORIZED FILES</span><h2>Register and open patient records</h2></div><span className="card-icon icon-blue"><UIIcon name="link" size={17} /></span></div>
                    <button className="button-secondary" type="button" onClick={registerDoctorIdentity} disabled={loading || !networkOkay || doctorKeyRegistered}>{doctorKeyRegistered ? "Encryption public key registered" : "Register this wallet’s encryption public key"}<span>→</span></button>
                    <label htmlFor="authorized-patient-address">Patient wallet address</label>
                    <input id="authorized-patient-address" value={authorizedPatientAddress} onChange={(event) => setAuthorizedPatientAddress(event.target.value.trim())} placeholder="0x…" autoComplete="off" />
                    <button className="button-primary" type="button" onClick={loadAuthorizedPatientRecords} disabled={loading || !networkOkay}>Load active record grants<span>→</span></button>
                    {results.length > 0 && (
                      <div className="share-session-details">
                        <strong>Patient-approved files</strong>
                        <div className="result-list">{results.map((result) => (
                          <div className="result-row" key={result.cid}>
                            <div><strong>{result.resultType}</strong><small>Contract-authorized encrypted file</small></div>
                            <button className="text-button" type="button" onClick={() => openEncryptedFile(result.cid)} disabled={decryptingCid === result.cid}>{decryptingCid === result.cid ? "Decrypting…" : "Decrypt & view (Protected)"}</button>
                          </div>
                        ))}</div>
                        <p>Doctor view-only mode: Downloads are disabled and anti-screenshot protections are enforced to safeguard patient privacy.</p>
                        <button className="button-secondary" type="button" onClick={clearDoctorShare}>Clear received keys from this browser</button>
                      </div>
                    )}
                  </section>
                </>
              )}

              {role === "lab" && activeTab === "lab" && (
                <>
                  {renderHeader("Lab workspace", "Prepare a result for a patient wallet with write permission.")}
                  <div className="provider-notice"><strong>Secure upload is not enabled.</strong> The contract must enforce write access, and the patient needs a securely shared decryption key. This demo does not yet implement the required key-sharing flow.</div>
                  <section className="card provider-card lab-form">
                    <div className="section-heading"><div><span className="card-kicker">RESULT SUBMISSION</span><h2>Upload a lab result</h2></div><span className="card-icon icon-blue"><UIIcon name="lab" size={17} /></span></div>
                    <p>Only use synthetic test files. Submission is disabled until patient-side decryption and write-access verification are supported.</p>
                    <label htmlFor="lab-patient">Patient wallet address</label>
                    <input id="lab-patient" placeholder="0x…" value={patientToView} onChange={(event) => setPatientToView(event.target.value)} autoComplete="off" />
                    <label htmlFor="lab-result-type">Result type</label>
                    <input id="lab-result-type" placeholder="e.g. sample_panel" value={labResultType} onChange={(event) => setLabResultType(event.target.value)} />
                    <label htmlFor="lab-result-file">Result file</label>
                    <input id="lab-result-file" type="file" onChange={(event) => setLabFile(event.target.files?.[0] || null)} />
                    <div className="key-binding-note">{labFile ? `${labFile.name} selected` : "Choose a synthetic result file to prepare the upload."}</div>
                    <div className="disabled-feature"><strong>Upload unavailable</strong><span>Write permission alone is insufficient: the patient must also be able to decrypt the uploaded result.</span></div>
                    <button className="button-primary" type="button" disabled>Upload result <span>→</span></button>
                  </section>
                </>
              )}
            </>
          )}
          <footer className="page-footer"><span>MEDCHAIN TESTNET DEMO</span><span>Never use real patient data · IPFS uploads are public</span></footer>
        </div>
      </main>

      <SecureViewer
        doc={viewerDoc}
        isOpen={Boolean(viewerDoc)}
        onClose={closeViewer}
        userRole={role}
        doctorAddress={role === "doctor" ? account : grantDoctorAddress}
        patientAddress={role === "doctor" ? authorizedPatientAddress : account}
        onDownload={role === "patient" ? handleViewerDownload : undefined}
      />

      <CenterNotification
        notification={centerNotification}
        onClose={dismissCenterNotification}
      />
    </div>
  );
}

export default App;