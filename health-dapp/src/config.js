const DEFAULT_CONTRACT_ADDRESS = "0x852fc62f85a82f4483f7cbae7720a5f31a113f8a";

const configuredAddress = (import.meta.env.VITE_CONTRACT_ADDRESS || DEFAULT_CONTRACT_ADDRESS).trim();
export const CONTRACT_ADDRESS = configuredAddress.toLowerCase();
export const PINATA_GATEWAY = import.meta.env.VITE_PINATA_GATEWAY || "gateway.pinata.cloud";
export const SEPOLIA_CHAIN_ID = 11155111;

export const CONTRACT_ABI = [
  // --- Core Patient & Record Functions ---
  "function createRecord(string calldata cid)",
  "function grantReadAccess(address doctor, uint256 durationSeconds)",
  "function grantWriteAccess(address provider, uint256 durationSeconds)",
  "function revokeReadAccess(address doctor)",
  "function revokeWriteAccess(address provider)",
  "function addResult(address patient, string calldata cid, string calldata resultType)",
  "function checkReadAccess(address patient) view returns (bool)",
  "function getResultCount(address patient) view returns (uint256)",
  "function getResult(address patient, uint256 index) view returns (string cid, string resultType, address provider, uint256 timestamp)",
  "function logAccess(address patient)",

  // --- Doctor & ECDH Key Functions ---
  "function registerProviderPublicKey(bytes publicKey)",
  "function providerPublicKeys(address) view returns (bytes)",
  "function grantRecordAccess(address doctor,string cid,tuple(uint256 durationSeconds,bytes ephemeralPublicKey,bytes encryptedFileKey,bytes iv,bytes salt) request)",
  "function revokeRecordAccess(address doctor,string cid)",
  "function checkRecordAccess(address patient,address doctor,string cid) view returns (bool)",
  "function getKeyBundle(address patient,string cid) view returns (bytes32 grantId,bytes ephemeralPublicKey,bytes encryptedFileKey,bytes iv,bytes salt,uint256 expiresAt)",
  "function logRecordAccess(address patient,string cid)",

  // --- Audit & Logs ---
  "function getLogCount() view returns (uint256)",
  "function logs(uint256) view returns (address patient, address actor, uint256 timestamp, string action)",
  "function recordCID(address) view returns (string)",

  // --- Hospital Integration Functions ---
  "function hospitals(address) view returns (string name, address admin, bool isActive)",
  "function approveConnection(address hospitalAdmin)",
  "function revokeConnection(address hospitalAdmin)",
  "function requestConnection(address patient)",
  "function hospitalConnections(address, address) view returns (bool)",
  "function getHospitalDoctors(address hospitalAdmin) view returns (address[])",
  "function doctorProfiles(address) view returns (string name, string specialty, address wallet, address hospitalAdmin)",
  "function getDoctorWalletByName(address hospitalAdmin, string calldata name) view returns (address)"
];