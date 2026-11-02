export const CONTRACT_ADDRESS = import.meta.env.VITE_CONTRACT_ADDRESS || "";
export const SEPOLIA_CHAIN_ID = 11155111;

export const CONTRACT_ABI = [
    // Hospital & Doctor Registration
    "function registerHospital(string calldata name) external",
    "function registerDoctor(string calldata name, string calldata specialty, address doctorWallet) external",
    "function getHospitalDoctors(address hospitalAdmin) external view returns (address[])",
    "function getDoctorWalletByName(address hospitalAdmin, string calldata name) external view returns (address)",
    "function hospitals(address) view returns (string name, address admin, bool isActive)",
    "function doctorProfiles(address) view returns (string name, string specialty, address wallet, address hospitalAdmin)",

    // Patient Connection
    "function requestConnection(address patient) external",
    "function approveConnection(address hospitalAdmin) external",
    "function hospitalConnections(address, address) view returns (bool)",

    // Patient Record Access
    "function recordCID(address) view returns (string)",
    "function getResultCount(address) view returns (uint256)",
    "function getResult(address, uint256) view returns (string, string, uint256)",
    "function checkRecordAccess(address patient, address doctor, string cid) view returns (bool)",
    "function getKeyBundle(address patient, string cid) view returns (bytes ephemeralPublicKey, bytes encryptedFileKey, bytes iv, bytes salt, uint256 expiresAt)"
];