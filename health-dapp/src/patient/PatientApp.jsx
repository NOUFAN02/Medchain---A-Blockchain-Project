import { useEffect, useRef, useState } from "react";
import { ethers } from "ethers";
import { ACTION_NAMES, CONTRACT_ABI, CONTRACT_ADDRESS, SEPOLIA_CHAIN_ID } from "../config";
import { fetchFromIpfs } from "../platform/ipfs";
import {
  decryptFile,
  decryptFileWithPassword,
  downloadDecryptedFile,
  encryptFile,
  getOrCreateDoctorIdentity,
  unwrapFileKeyForDoctor,
  wrapFileKeyForDoctor,
  unlockFileKey,
} from "../fileCrypto";
import { api, fetchAuthorizedFile, logout } from "../platform/session";
import { switchToSepolia } from "../platform/wallet";
import { SecureViewer } from "./SecureViewer";
import { CenterNotification } from "./CenterNotification";
import "./index.css";
import "./PatientApp.css";

const GRANT_ON_APPROVAL_SECONDS = 30 * 86400;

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

const navigation = [
  { id: "overview", label: "Overview", icon: "◫", patientOnly: true },
  { id: "access", label: "Consultation sharing", icon: "⌘", patientOnly: true },
  { id: "hospitals", label: "Hospitals & Doctors", icon: "🏥", patientOnly: true },
  { id: "records", label: "Health records", icon: "▤", patientOnly: true },
  { id: "audit", label: "Audit trail", icon: "≋", patientOnly: true },
  { id: "doctor", label: "Doctor workspace", icon: "◉", doctorOnly: true },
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

/**
 * Patient portal. `session` comes from the platform sign-in. With `embed`, it
 * renders the doctor's protected record viewer inside the doctor workspace.
 */
function App({ session, embed = null }) {
  const account = session.address;
  const portalMode = embed ? "doctor" : "patient";
  const [role, setRole] = useState("none");
  const [activeTab, setActiveTab] = useState("overview");
  const [networkOkay, setNetworkOkay] = useState(false);
  const [myRecordCID, setMyRecordCID] = useState("");
  const [patientUploadFile, setPatientUploadFile] = useState(null);
  const [patientUploadPassword, setPatientUploadPassword] = useState("");
  const [patientUploadCondition, setPatientUploadCondition] = useState("");
  const [pendingPatientRecord, setPendingPatientRecord] = useState(null);
  const [results, setResults] = useState([]);
  const [keyEntries, setKeyEntries] = useState([]);
  const [logs, setLogs] = useState([]);
  const [recordConditions, setRecordConditions] = useState({});
  const [selectedRecordCids, setSelectedRecordCids] = useState([]);
  const [status, setStatus] = useState(emptyStatus);
  const [loading, setLoading] = useState(false);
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
  // On-chain identities (hospital / doctor) for addresses shown in records and the audit trail.
  const [identities, setIdentities] = useState({});
  const [selectedHospitalAddress, setSelectedHospitalAddress] = useState("");
  const [hospitalDoctors, setHospitalDoctors] = useState([]);
  const autoLoadPatientRef = useRef(false);
  const autoOpenRecordRef = useRef(false);

  useEffect(() => {
    if (!embed) return;
    document.body.classList.add("secure-record-embed");
    if (ethers.isAddress(embed.patient || "")) setAuthorizedPatientAddress(embed.patient);
  }, []);

  useEffect(() => {
    if (role === "doctor" && account && ethers.isAddress(embed?.patient || "") && !autoLoadPatientRef.current) {
      autoLoadPatientRef.current = true;
      loadAuthorizedPatientRecords(embed.patient);
    }
  }, [role, account]);

  useEffect(() => {
    viewerDocRef.current = viewerDoc;
  }, [viewerDoc]);

  useEffect(() => {
    const secureCid = embed?.cid?.trim();
    if (!secureCid || role !== "doctor" || !account || autoOpenRecordRef.current) return;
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
    if (!withSigner) return new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, provider);
    const signer = await provider.getSigner();
    const signerAddress = (await signer.getAddress()).toLowerCase();
    if (signerAddress !== account) {
      throw new Error(`MetaMask is using ${signerAddress}. Switch back to the signed-in wallet ${account}.`);
    }
    return new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
  }

  async function loadLogs(patientAddress = account) {
    if (!patientAddress) return;
    try {
      const contract = await getContract();
      // The contract keeps a per-patient log, so nothing is missed on a busy contract.
      const count = Number(await contract.getPatientLogCount(patientAddress));
      const fetched = [];
      for (let i = count - 1; i >= Math.max(0, count - 50); i -= 1) {
        const log = await contract.getPatientLog(patientAddress, i);
        fetched.push({
          patient: patientAddress,
          actor: log.actor,
          timestamp: Number(log.timestamp),
          action: ACTION_NAMES[Number(log.action)] || "unknown_action",
        });
      }
      if (latestAccountRef.current === patientAddress.toLowerCase()) {
        setLogs(fetched);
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
      // Connection state (24h request window, 24h approval) is enforced by the contract.
      const hospitalAddresses = await contract.getPatientHospitals(patientAddress);
      const pending = [];
      const approved = [];
      for (const address of hospitalAddresses) {
        const [connection, hospitalData] = await Promise.all([
          contract.getConnection(patientAddress, address),
          contract.hospitals(address),
        ]);
        if (!hospitalData.isActive) continue;
        if (connection.active) {
          const docAddresses = await contract.getHospitalDoctors(address);
          const profiles = await Promise.all(docAddresses.map((docAddress) => contract.doctorProfiles(docAddress)));
          const doctors = profiles
            .filter((profile) => profile.wallet && profile.wallet !== ethers.ZeroAddress)
            .map((profile) => ({ name: profile.name, specialty: profile.specialty, wallet: profile.wallet }));
          approved.push({ address, name: hospitalData.name, doctors, expiresAt: Number(connection.expiresAt) });
        } else if (connection.pending) {
          pending.push({ address, name: hospitalData.name, requestedAt: Number(connection.requestedAt) });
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
      const copies = await api("/api/hms/patient-copies");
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
      let approvedCid;
      let grantWarning = "";
      if (status === "approved") {
        const password = window.prompt("Enter a record password with at least 12 characters to encrypt this approved copy on MedChain.");
        if (password === null) return;
        if (password.length < 12) throw new Error("Record password must contain at least 12 characters.");
        setLoading(true);
        // Store the actual lab result file when there is one, not just its summary text.
        let sourceFile;
        if (copy?.resultFile && copy.sourceId) {
          const { blob } = await fetchAuthorizedFile(`/api/hms/orders/${encodeURIComponent(copy.sourceId)}/result-file`);
          sourceFile = new File([blob], copy.resultFile.fileName, { type: copy.resultFile.contentType || blob.type || "application/octet-stream" });
        } else {
          sourceFile = new File([`${title}\n\n${copy?.details || ""}`], `${copy?.source || "hms"}-copy.txt`, { type: "text/plain" });
        }
        const encrypted = await encryptFile(sourceFile, password);
        const cid = await uploadFile(encrypted.blob, `${copy?.source || "hms"}-approved-${getNowTimestamp()}.medchain`);
        const contract = await getContract(true);
        if (!myRecordCID) {
          const createTx = await contract.createRecord(cid);
          await createTx.wait();
          setMyRecordCID(cid);
        }
        const addTx = await contract.addResult(account, cid, copy?.source === "lab" ? "laboratory_result" : "prescription");
        await addTx.wait();
        approvedCid = cid;
        if (copy?.doctorWallet && ethers.isAddress(copy.doctorWallet)) {
          try {
            const doctorPublicKey = await contract.providerPublicKeys(copy.doctorWallet);
            if (doctorPublicKey === "0x" || ethers.getBytes(doctorPublicKey).length !== 65) {
              grantWarning = " The ordering doctor has not registered an encryption key yet, so it was not shared with them.";
            } else {
              const fileKeyBase64 = await unlockFileKey(encrypted.blob, password);
              const bundle = await wrapFileKeyForDoctor({ patientAddress: account, doctorAddress: copy.doctorWallet, cid, fileKeyBase64, doctorPublicKey: ethers.hexlify(doctorPublicKey) });
              const grantTx = await contract.grantRecordAccess(copy.doctorWallet, cid, {
                durationSeconds: GRANT_ON_APPROVAL_SECONDS,
                ephemeralPublicKey: ethers.hexlify(bundle.ephemeralPublic),
                encryptedFileKey: ethers.hexlify(bundle.ciphertext),
                iv: ethers.hexlify(bundle.iv),
                salt: ethers.hexlify(bundle.salt),
              });
              await grantTx.wait();
            }
          } catch (grantError) {
            grantWarning = ` It was saved, but sharing with the ordering doctor failed: ${friendlyError(grantError)}`;
          }
        }
      }
      const updatedCopy = await api(`/api/hms/patient-copies/${encodeURIComponent(copyId)}`, { method: "PATCH", body: { status, ...(approvedCid ? { cid: approvedCid } : {}) } });
      setPatientCopies((current) => current.map((item) => item.id === copyId ? updatedCopy : item));
      await detectRole(account, "patient");
      const message = status === "approved"
        ? `${title} was encrypted and added to your MedChain record.${grantWarning}`
        : `${title} rejected.`;
      setStatus({ type: status === "approved" && !grantWarning ? "success" : "info", msg: message });
      triggerCenterNotification(status === "approved" ? "success" : "info", "Patient Copy Updated", message);
    } catch (error) {
      setStatus({ type: "error", msg: friendlyError(error) });
      triggerCenterNotification("error", "Patient Copy Update Failed", friendlyError(error));
    } finally {
      setLoading(false);
    }
  }

  async function revokeHospitalConnection(hospitalAddress, hospitalName) {
    try {
      setLoading(true);
      const contract = await getContract(true);
      // The hospital and its doctors lose access as soon as this transaction confirms.
      const tx = await contract.revokeConnection(hospitalAddress);
      await tx.wait();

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
    } finally {
      setLoading(false);
    }
  }

  async function respondToHospital(hospital, approve) {
    setLoading(true);
    try {
      const contract = await getContract(true);
      const tx = approve ? await contract.approveConnection(hospital.address) : await contract.rejectConnection(hospital.address);
      await tx.wait();
      await loadHospitalRequests();
      if (approve) await loadPatientCopies();
      const message = approve ? `Connected to ${hospital.name} for 24 hours.` : `Declined the request from ${hospital.name}.`;
      setStatus({ type: "success", msg: message });
      triggerCenterNotification("success", approve ? "Hospital Connected" : "Request Declined", message);
    } catch (err) {
      const errorMsg = friendlyError(err);
      setStatus({ type: "error", msg: errorMsg });
      triggerCenterNotification("error", "Connection Failed", errorMsg);
    } finally {
      setLoading(false);
    }
  }

  async function viewCopyResultFile(copy) {
    try {
      const { blob } = await fetchAuthorizedFile(`/api/hms/orders/${encodeURIComponent(copy.sourceId)}/result-file`);
      const typedBlob = new Blob([blob], { type: copy.resultFile.contentType || blob.type });
      if (viewerDoc?.objectUrl) URL.revokeObjectURL(viewerDoc.objectUrl);
      setViewerDoc({
        cid: copy.id,
        blob: typedBlob,
        fileName: copy.resultFile.fileName,
        contentType: typedBlob.type || "application/octet-stream",
        size: typedBlob.size,
        textContent: null,
        objectUrl: URL.createObjectURL(typedBlob),
        openedAt: getNowIso(),
      });
    } catch (error) {
      setStatus({ type: "error", msg: friendlyError(error) });
    }
  }

  async function detectRole(wallet = account, designation = portalMode) {
    if (!wallet) return;
    latestAccountRef.current = wallet.toLowerCase();
    setLoading(true);
    try {
      if (designation === "doctor") {
        try {
          const contract = await getContract();
          const publicKey = await contract.providerPublicKeys(wallet);
          setDoctorKeyRegistered(publicKey !== "0x" && ethers.hexlify(publicKey).length === 132);
        } catch {
          setDoctorKeyRegistered(false);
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
          setMyRecordCID(cid);
          setResults(loadedResults);
          setRecordConditions(getRecordConditions(wallet));
          await loadLogs(wallet);
          await loadHospitalRequests(wallet);
          await loadPatientCopies(wallet);
        }
      } else if (latestAccountRef.current === wallet.toLowerCase()) {
        // No records yet, but the patient can still answer hospital requests and copies.
        setRole("patient");
        setMyRecordCID("");
        setResults([]);
        setRecordConditions(getRecordConditions(wallet));
        await loadLogs(wallet);
        await loadHospitalRequests(wallet);
        await loadPatientCopies(wallet);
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

  // The platform signs the user out if MetaMask switches accounts, so only the
  // network needs watching here.
  useEffect(() => {
    latestAccountRef.current = account;
    if (!window.ethereum) {
      setStatus({ type: "error", msg: "MetaMask was not detected. Install it to use MedChain." });
      return undefined;
    }
    checkNetwork()
      .then((okay) => (okay ? detectRole(account, portalMode) : setStatus({ type: "error", msg: "Switch MetaMask to Sepolia to use the dashboard." })))
      .catch((error) => setStatus({ type: "error", msg: friendlyError(error) }));
    const handleChainChanged = () => {
      checkNetwork().then((okay) => {
        if (okay) detectRole(account, portalMode);
        else setStatus({ type: "error", msg: "Switch MetaMask to Sepolia to use the dashboard." });
      }).catch((error) => setStatus({ type: "error", msg: friendlyError(error) }));
    };
    window.ethereum.on("chainChanged", handleChainChanged);
    return () => window.ethereum.removeListener?.("chainChanged", handleChainChanged);
  }, []);

  async function uploadFile(file, fileName) {
    const payload = await api("/api/upload", {
      method: "POST",
      body: file,
      headers: {
        "Content-Type": "application/octet-stream",
        "X-File-Name": encodeURIComponent(fileName),
      },
    });
    return payload.cid;
  }

  async function registerDoctorIdentity() {
    setLoading(true);
    try {
      const identity = await getOrCreateDoctorIdentity(account);
      const contract = await getContract(true);
      const tx = await contract.registerProviderPublicKey(ethers.hexlify(identity.publicKey));
      await tx.wait();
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
        const fileKeyBase64 = await unlockFileKey(await fetchFromIpfs(cid), password);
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

      const encryptedBlob = await fetchFromIpfs(cid);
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

  // Look up who each address is on-chain: a hospital, or a doctor and their hospital.
  useEffect(() => {
    if (role !== "patient") return undefined;
    const addresses = new Set();
    results.forEach((result) => result.provider && addresses.add(result.provider.toLowerCase()));
    logs.forEach((log) => addresses.add(log.actor.toLowerCase()));
    patientCopies.forEach((copy) => {
      if (copy.hospitalAddress) addresses.add(copy.hospitalAddress.toLowerCase());
      if (copy.doctorWallet) addresses.add(copy.doctorWallet.toLowerCase());
    });
    const missing = [...addresses].filter((address) => ethers.isAddress(address) && address !== account && !identities[address]);
    if (missing.length === 0) return undefined;
    let cancelled = false;
    (async () => {
      const contract = await getContract();
      const hospitalNames = new Map();
      const hospitalName = async (address) => {
        if (!hospitalNames.has(address)) hospitalNames.set(address, (await contract.hospitals(address)).name);
        return hospitalNames.get(address);
      };
      const found = {};
      await Promise.all(missing.map(async (address) => {
        const [hospital, doctor] = await Promise.all([contract.hospitals(address), contract.doctorProfiles(address)]);
        if (hospital.name) found[address] = { kind: "hospital", name: hospital.name };
        else if (doctor.wallet !== ethers.ZeroAddress) found[address] = { kind: "doctor", name: doctor.name, specialty: doctor.specialty, hospital: await hospitalName(doctor.hospitalAdmin) };
        else found[address] = { kind: "unknown" };
      }));
      if (!cancelled) setIdentities((current) => ({ ...current, ...found }));
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [role, results, logs, patientCopies]);

  const shortAddress = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;
  const doctorTitle = (name) => (/^dr\.?\s/i.test(name) ? name : `Dr. ${name}`);

  /** Human-readable name for an address: you, a hospital, or a doctor and their hospital. */
  function describeAddress(address) {
    const key = (address || "").toLowerCase();
    if (key === account) return { title: "You", subtitle: "Patient" };
    const identity = identities[key];
    if (identity?.kind === "hospital") return { title: identity.name, subtitle: "Hospital" };
    if (identity?.kind === "doctor") return { title: doctorTitle(identity.name), subtitle: [identity.specialty, identity.hospital].filter(Boolean).join(" · ") };
    return { title: key ? shortAddress(key) : "Unknown", subtitle: identity ? "Wallet not registered on MedChain" : "Looking up…" };
  }

  /** Where a record came from: your own upload, a hospital copy, or a provider with write access. */
  function describeRecord(result) {
    const copy = patientCopies.find((item) => item.cid && item.cid === result.cid);
    const typeLabels = { patient_record: "Your upload", laboratory_result: "Laboratory result", prescription: "Prescription" };
    if (copy) {
      const hospital = identities[copy.hospitalAddress?.toLowerCase()]?.name || "Hospital";
      return {
        type: copy.source === "lab" ? "Laboratory result" : "Prescription",
        title: copy.doctorName ? doctorTitle(copy.doctorName) : hospital,
        subtitle: copy.doctorName ? `${hospital} · approved by you` : "Approved by you",
      };
    }
    const provider = (result.provider || account).toLowerCase();
    if (provider === account) {
      return {
        type: typeLabels[result.resultType] || "Your upload",
        title: result.resultType === "patient_record" || !typeLabels[result.resultType] ? "You" : "Hospital copy",
        subtitle: result.resultType === "patient_record" || !typeLabels[result.resultType] ? "Uploaded from this wallet" : "Approved by you",
      };
    }
    return { type: typeLabels[result.resultType] || result.resultType.replaceAll("_", " "), ...describeAddress(provider) };
  }

  const recordName = (result) => (recordConditions[result.cid] || result.resultType).replaceAll("_", " ");

  const renderIdentity = ({ title, subtitle }, address) => (
    <span className="identity-cell">
      <strong>{title}</strong>
      <small>{subtitle}{address && title !== shortAddress(address) ? ` · ${shortAddress(address)}` : ""}</small>
    </span>
  );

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

  return (
    <div className="dashboard-container">
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="MedChain home">
          <span className="brand-mark">M</span>
          <span><strong>medchain</strong><small>HEALTH DATA PORTAL</small></span>
        </a>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="navigation" aria-label="Main navigation">
          {navigation.filter((item) => !item.patientOnly || showPatientNavigation)
            .filter((item) => !item.doctorOnly || showDoctorNavigation)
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
        <div className="sidebar-bottom">
          <div className="wallet-card">
            <span className="wallet-dot" />
            <div className="wallet-details"><small>SIGNED IN AS PATIENT</small><strong>{account.slice(0, 6)}…{account.slice(-4)}</strong></div>
            <button className="disconnect-button" type="button" title="Sign out" onClick={logout} aria-label="Sign out"><UIIcon name="close" size={15} /></button>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">Workspace <span>/</span> {activeTab === "overview" ? "Overview" : navigation.find((item) => item.id === activeTab)?.label || "Workspace"}</div>
          <div className="topbar-right"><span className="testnet-tag"><span /> TESTNET</span><span className="topbar-account">{account.slice(0, 6)}…{account.slice(-4)}</span><button className="signout-button" type="button" onClick={logout} title="Sign out and return to the login page"><UIIcon name="arrow" size={14} />Sign out</button></div>
        </header>
        <div className="content">

          {account && (
            <>
              {renderAlert()}
              {!networkOkay && <div className="network-warning"><strong>Wrong network.</strong> Switch MetaMask to Sepolia before using the dashboard. <button className="text-button" type="button" onClick={() => switchToSepolia().catch((error) => setStatus({ type: "error", msg: friendlyError(error) }))}>Switch network</button></div>}
              {loading && role === "none" && <div className="empty-state">Loading your MedChain record…</div>}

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
                          <div className="activity-item" key={`${log.timestamp}-${index}`}><span className="activity-marker"><UIIcon name="external" size={14} /></span><div><strong>{log.action.replaceAll("_", " ")}</strong><span>{describeAddress(log.actor).title}</span></div><time>{new Date(log.timestamp * 1000).toLocaleDateString()}</time></div>
                        ))}</div>
                      ) : <div className="empty-state">No recent events associated with this demo identity.</div>}
                    </section>
                  </div>
                  {results.length > 0 && (
                    <section className="card owned-files-card">
                      <div className="section-heading"><div><span className="card-kicker">ENCRYPTED CONTENT</span><h2>Your health records</h2></div><button className="text-button" type="button" onClick={() => setActiveTab("records")}>View all {results.length} →</button></div>
                      <div className="result-list">{results.slice(0, 4).map((result) => (
                        <div className="result-row" key={result.cid}>
                          <div><strong>{recordName(result)}</strong><small>{describeRecord(result).type} · added by {describeRecord(result).title}{result.timestamp ? ` · ${new Date(result.timestamp * 1000).toLocaleDateString()}` : ""}</small></div>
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
                      <p style={{ color: "#64748b", fontSize: "14px" }}>These hospitals asked to connect. A request expires 24 hours after it was sent.</p>
                      <div style={{ marginTop: "15px" }}>
                        {pendingHospitals.map((h) => (
                          <div key={h.address} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap", padding: "10px 0", borderBottom: "1px solid #eee" }}>
                            <div><strong style={{ fontSize: "16px" }}>{h.name}</strong><div style={{ fontSize: "12px", color: "#64748b" }}>Requested {new Date(h.requestedAt * 1000).toLocaleString()}</div></div>
                            <div style={{ display: "flex", gap: "8px" }}>
                              <button className="button-primary" type="button" disabled={loading} onClick={() => respondToHospital(h, true)}>Approve Connection</button>
                              <button className="button-secondary" type="button" disabled={loading} onClick={() => respondToHospital(h, false)}>Decline</button>
                            </div>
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
                        <div><strong>{copy.title}</strong><div style={{ fontSize: "12px", color: "#64748b" }}>{copy.details}</div>{copy.resultFile && <button type="button" className="text-button" style={{ fontSize: "12px", padding: 0 }} onClick={() => viewCopyResultFile(copy)}>View laboratory result: {copy.resultFile.fileName}</button>}</div>
                        <div style={{ display: "flex", gap: "8px" }}><button className="button-primary" disabled={loading} onClick={() => updatePatientCopy(copy.id, "approved", copy.title)}>Approve & Add</button><button className="button-secondary" disabled={loading} onClick={() => updatePatientCopy(copy.id, "rejected", copy.title)}>Reject</button></div>
                      </div>
                    )) : <div className="empty-state">No pending hospital copies.</div>}
                    {patientCopies.filter((copy) => copy.status === "Approved").length > 0 && (
                      <div style={{ marginTop: "16px", fontSize: "13px", color: "#047857" }}><strong>{patientCopies.filter((copy) => copy.status === "Approved").length}</strong> approved copy/copies are saved in your patient copy history.</div>
                    )}
                  </section>

                  <section className="card" style={{ padding: "20px", marginBottom: "20px" }}>
                    <h2 style={{ marginTop: 0 }}>Approved Hospitals</h2>
                    <p style={{ color: "#64748b", fontSize: "14px" }}>An approval lasts 24 hours, after which the hospital must ask again. You can cancel it at any time.</p>
                    {approvedHospitals.length > 0 ? approvedHospitals.map((hospital) => (
                      <div key={hospital.address} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", padding: "14px 0", borderBottom: "1px solid #eee" }}>
                        <button
                          type="button"
                          className={selectedHospitalAddress.toLowerCase() === hospital.address.toLowerCase() ? "button-primary" : "button-secondary"}
                          onClick={() => { setSelectedHospitalAddress(hospital.address); setHospitalDoctors(hospital.doctors); }}
                          style={{ textAlign: "left", flex: 1 }}
                        >
                          <strong>{hospital.name}</strong>
                          <div style={{ fontSize: "12px", opacity: 0.75 }}>{hospital.doctors.length} registered doctor(s) · connected until {new Date(hospital.expiresAt * 1000).toLocaleString()}</div>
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
                    <div className="table-scroll"><table className="data-table"><thead><tr><th>Action</th><th>Who</th><th>Wallet</th><th>Timestamp</th></tr></thead>
                      <tbody>{logs.length === 0 ? <tr><td colSpan="4"><div className="empty-state">No activity recorded for this identity yet.</div></td></tr> : logs.map((log, index) => (
                        <tr key={`${log.timestamp}-${index}`}><td><span className="action-pill">{log.action.replaceAll("_", " ")}</span></td><td>{renderIdentity(describeAddress(log.actor))}</td><td><code title={log.actor}>{shortAddress(log.actor)}</code></td><td>{new Date(log.timestamp * 1000).toLocaleString()}</td></tr>
                      ))}</tbody></table></div>
                  </section>
                </>
              )}

              {role === "patient" && activeTab === "records" && (
                <>
                  {renderHeader("Health records", "Every encrypted file in your MedChain record and where it came from.")}
                  <section className="card table-card">
                    <div className="section-heading"><div><span className="card-kicker">ENCRYPTED CONTENT</span><h2>Your health records</h2></div><span className="status-tag">{results.length} FILES</span></div>
                    <div className="table-scroll"><table className="data-table"><thead><tr><th>Record</th><th>Type</th><th>Added by</th><th>Date added</th><th aria-label="Actions" /></tr></thead>
                      <tbody>{results.length === 0 ? <tr><td colSpan="5"><div className="empty-state">No records yet. Upload one from Overview, or approve a hospital copy in Hospitals &amp; Doctors.</div></td></tr> : [...results].sort((a, b) => b.timestamp - a.timestamp).map((result) => {
                        const source = describeRecord(result);
                        return (
                          <tr key={result.cid}>
                            <td><span className="identity-cell"><strong>{recordName(result)}</strong><small title={result.cid}>{result.cid.slice(0, 10)}…{result.cid.slice(-6)}</small></span></td>
                            <td><span className="action-pill">{source.type}</span></td>
                            <td>{renderIdentity(source)}</td>
                            <td>{result.timestamp ? new Date(result.timestamp * 1000).toLocaleString() : "—"}</td>
                            <td><button className="text-button" type="button" onClick={() => openEncryptedFile(result.cid)} disabled={decryptingCid === result.cid}>{decryptingCid === result.cid ? "Decrypting…" : "Decrypt & view"}</button></td>
                          </tr>
                        );
                      })}</tbody></table></div>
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