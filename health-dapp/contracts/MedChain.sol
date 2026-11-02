// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract MedChain {
    struct Result {
        string cid;
        string resultType;
        address provider;
        uint256 timestamp;
    }

    struct AccessLog {
        address patient;
        address actor;
        uint256 timestamp;
        string action;
    }

    struct RecordAccessRequest {
        uint256 durationSeconds;
        bytes ephemeralPublicKey;
        bytes encryptedFileKey;
        bytes iv;
        bytes salt;
    }

    struct KeyBundle {
        bytes32 grantId;
        bytes ephemeralPublicKey;
        bytes encryptedFileKey;
        bytes iv;
        bytes salt;
        uint256 expiresAt;
        bool revoked;
    }

    // --- NEW: Hospital & Doctor Structs ---
    struct Hospital {
        string name;
        address admin;
        bool isActive;
    }

    struct Doctor {
        string name;
        string specialty;
        address wallet;
        address hospitalAdmin;
    }

    // --- Existing Mappings ---
    mapping(address => string) public recordCID;
    mapping(address => bytes) public providerPublicKeys;
    mapping(address => Result[]) private patientResults;
    mapping(address => mapping(address => uint256)) private readAccessExpiry;
    mapping(address => mapping(address => uint256)) private writeAccessExpiry;
    mapping(address => mapping(address => mapping(string => KeyBundle))) private recordKeyBundles;
    AccessLog[] public logs;

    // --- NEW: Hospital & Doctor Mappings ---
    mapping(address => Hospital) public hospitals;
    mapping(string => address) public hospitalByName;
    mapping(address => address[]) public hospitalDoctorsList; // Hospital Admin -> List of Doctor Wallets
    mapping(address => Doctor) public doctorProfiles; // Doctor Wallet -> Profile
    mapping(address => mapping(address => bool)) public hospitalConnections; // Patient -> Hospital Admin -> Is Connected

    // --- Events ---
    event RecordCreated(address indexed patient, string cid);
    event ResultAdded(address indexed patient, address indexed provider, string cid, string resultType);
    event ReadAccessUpdated(address indexed patient, address indexed doctor, uint256 expiresAt);
    event RecordAccessUpdated(address indexed patient, address indexed doctor, string cid, uint256 expiresAt);
    event ProviderPublicKeyUpdated(address indexed provider);
    event WriteAccessUpdated(address indexed patient, address indexed provider, uint256 expiresAt);
    
    // --- NEW: Events ---
    event HospitalRegistered(address indexed admin, string name);
    event DoctorRegistered(address indexed admin, address indexed doctorWallet, string name, string specialty);
    event ConnectionRequested(address indexed patient, address indexed hospitalAdmin);
    event ConnectionApproved(address indexed patient, address indexed hospitalAdmin);
  event ConnectionRevoked(address indexed patient, address indexed hospitalAdmin);

    // --- Core Functions ---
    function createRecord(string calldata cid) external {
        require(bytes(cid).length > 0, "CID is required");
        require(bytes(recordCID[msg.sender]).length == 0, "Record already exists");

        recordCID[msg.sender] = cid;
        emit RecordCreated(msg.sender, cid);
        _appendLog(msg.sender, msg.sender, "record_created");
    }

    function registerProviderPublicKey(bytes calldata publicKey) external {
        require(publicKey.length == 65, "Invalid P-256 public key length");
        require(publicKey[0] == 0x04, "Public key must be uncompressed");
        providerPublicKeys[msg.sender] = publicKey;
        emit ProviderPublicKeyUpdated(msg.sender);
        _appendLog(msg.sender, msg.sender, "provider_key_registered");
    }

    function grantRecordAccess(
        address doctor,
        string calldata cid,
        RecordAccessRequest calldata request
    ) external {
        require(doctor != address(0), "Invalid doctor");
        require(doctor != msg.sender, "Doctor must differ from patient");
        require(request.durationSeconds > 0 && request.durationSeconds <= 30 days, "Invalid duration");
        require(bytes(cid).length > 0 && _patientHasCid(msg.sender, cid), "Record not found");
        require(providerPublicKeys[doctor].length == 65, "Doctor public key not registered");
        require(request.ephemeralPublicKey.length == 65 && request.ephemeralPublicKey[0] == 0x04, "Invalid ephemeral key");
        require(request.encryptedFileKey.length == 48, "Invalid wrapped file key");
        require(request.iv.length == 12, "Invalid IV length");
        require(request.salt.length == 32, "Invalid salt length");

        uint256 expiresAt = block.timestamp + request.durationSeconds;
        KeyBundle storage bundle = recordKeyBundles[msg.sender][doctor][cid];
        bundle.grantId = keccak256(abi.encodePacked(msg.sender, doctor, cid, expiresAt, block.number));
        bundle.ephemeralPublicKey = request.ephemeralPublicKey;
        bundle.encryptedFileKey = request.encryptedFileKey;
        bundle.iv = request.iv;
        bundle.salt = request.salt;
        bundle.expiresAt = expiresAt;
        bundle.revoked = false;
        emit RecordAccessUpdated(msg.sender, doctor, cid, expiresAt);
        _appendLog(msg.sender, msg.sender, "record_access_granted");
    }

    function revokeRecordAccess(address doctor, string calldata cid) external {
        KeyBundle storage bundle = recordKeyBundles[msg.sender][doctor][cid];
        require(bundle.expiresAt > 0, "Record grant not found");
        bundle.revoked = true;
        emit RecordAccessUpdated(msg.sender, doctor, cid, 0);
        _appendLog(msg.sender, msg.sender, "record_access_revoked");
    }

    function checkRecordAccess(address patient, address doctor, string calldata cid)
        external view returns (bool)
    {
        KeyBundle storage bundle = recordKeyBundles[patient][doctor][cid];
        return !bundle.revoked && bundle.expiresAt > block.timestamp;
    }

    function logRecordAccess(address patient, string calldata cid) external {
        KeyBundle storage bundle = recordKeyBundles[patient][msg.sender][cid];
        require(bundle.expiresAt > block.timestamp && !bundle.revoked, "No record access");
        _appendLog(patient, msg.sender, "record_accessed");
    }

    function getKeyBundle(address patient, string calldata cid)
        external view returns (
            bytes32 grantId,
            bytes memory ephemeralPublicKey,
            bytes memory encryptedFileKey,
            bytes memory iv,
            bytes memory salt,
            uint256 expiresAt
        )
    {
        KeyBundle storage bundle = recordKeyBundles[patient][msg.sender][cid];
        require(bundle.expiresAt > block.timestamp, "Access expired");
        require(!bundle.revoked, "Access revoked");
        return (bundle.grantId, bundle.ephemeralPublicKey, bundle.encryptedFileKey, bundle.iv, bundle.salt, bundle.expiresAt);
    }

    function grantReadAccess(address doctor, uint256 durationSeconds) external {
        require(doctor != address(0), "Invalid doctor");
        require(durationSeconds > 0, "Duration must be positive");
        require(bytes(recordCID[msg.sender]).length > 0, "Patient record not found");

        uint256 expiresAt = block.timestamp + durationSeconds;
        readAccessExpiry[msg.sender][doctor] = expiresAt;
        emit ReadAccessUpdated(msg.sender, doctor, expiresAt);
        _appendLog(msg.sender, msg.sender, "read_access_granted");
    }

    function grantWriteAccess(address provider, uint256 durationSeconds) external {
        require(provider != address(0), "Invalid provider");
        require(durationSeconds > 0, "Duration must be positive");
        require(bytes(recordCID[msg.sender]).length > 0, "Patient record not found");

        uint256 expiresAt = block.timestamp + durationSeconds;
        writeAccessExpiry[msg.sender][provider] = expiresAt;
        emit WriteAccessUpdated(msg.sender, provider, expiresAt);
        _appendLog(msg.sender, msg.sender, "write_access_granted");
    }

    function revokeReadAccess(address doctor) external {
        readAccessExpiry[msg.sender][doctor] = 0;
        emit ReadAccessUpdated(msg.sender, doctor, 0);
        _appendLog(msg.sender, msg.sender, "read_access_revoked");
    }

    function revokeWriteAccess(address provider) external {
        writeAccessExpiry[msg.sender][provider] = 0;
        emit WriteAccessUpdated(msg.sender, provider, 0);
        _appendLog(msg.sender, msg.sender, "write_access_revoked");
    }

    function addResult(address patient, string calldata cid, string calldata resultType) external {
        require(patient != address(0), "Invalid patient");
        require(bytes(recordCID[patient]).length > 0, "Patient record not found");
        require(bytes(cid).length > 0, "CID is required");
        require(bytes(resultType).length > 0, "Result type is required");
        require(
            msg.sender == patient || writeAccessExpiry[patient][msg.sender] > block.timestamp,
            "No write access"
        );

        patientResults[patient].push(Result({
            cid: cid,
            resultType: resultType,
            provider: msg.sender,
            timestamp: block.timestamp
        }));
        emit ResultAdded(patient, msg.sender, cid, resultType);
        _appendLog(patient, msg.sender, "result_added");
    }

    function checkReadAccess(address patient) external view returns (bool) {
        return msg.sender == patient || readAccessExpiry[patient][msg.sender] > block.timestamp;
    }

    function getResultCount(address patient) external view returns (uint256) {
        return patientResults[patient].length;
    }

    function getResult(address patient, uint256 index)
        external
        view
        returns (string memory cid, string memory resultType, address provider, uint256 timestamp)
    {
        Result storage result = patientResults[patient][index];
        return (result.cid, result.resultType, result.provider, result.timestamp);
    }

    function logAccess(address patient) external {
        require(
            msg.sender == patient || readAccessExpiry[patient][msg.sender] > block.timestamp,
            "No read access"
        );
        _appendLog(patient, msg.sender, "access");
    }

    function getLogCount() external view returns (uint256) {
        return logs.length;
    }

    // --- NEW: Hospital & Doctor Functions ---

    function registerHospital(string calldata name) external {
        require(bytes(name).length > 0, "Hospital name required");
        require(!hospitals[msg.sender].isActive, "Hospital already registered");
        
        hospitals[msg.sender] = Hospital(name, msg.sender, true);
        hospitalByName[name] = msg.sender;
        
        emit HospitalRegistered(msg.sender, name);
        _appendLog(msg.sender, msg.sender, "hospital_registered");
    }

    function registerDoctor(
        string calldata name, 
        string calldata specialty, 
        address doctorWallet
    ) external {
        require(hospitals[msg.sender].isActive, "Only registered hospitals can add doctors");
        require(doctorWallet != address(0), "Invalid doctor wallet");
        
        doctorProfiles[doctorWallet] = Doctor(name, specialty, doctorWallet, msg.sender);
        hospitalDoctorsList[msg.sender].push(doctorWallet);
        
        emit DoctorRegistered(msg.sender, doctorWallet, name, specialty);
        _appendLog(msg.sender, doctorWallet, "doctor_registered");
    }

    function getHospitalDoctors(address hospitalAdmin) external view returns (address[] memory) {
        return hospitalDoctorsList[hospitalAdmin];
    }

    function getDoctorWalletByName(address hospitalAdmin, string calldata name) external view returns (address) {
        address[] memory docs = hospitalDoctorsList[hospitalAdmin];
        for (uint256 i = 0; i < docs.length; i++) {
            if (keccak256(bytes(doctorProfiles[docs[i]].name)) == keccak256(bytes(name))) {
                return docs[i];
            }
        }
        return address(0);
    }

    function requestConnection(address patient) external {
        require(hospitals[msg.sender].isActive, "Not a registered hospital");
        require(patient != address(0), "Invalid patient");
        
        emit ConnectionRequested(patient, msg.sender);
        _appendLog(patient, msg.sender, "connection_requested");
    }

    function approveConnection(address hospitalAdmin) external {
        require(hospitals[hospitalAdmin].isActive, "Not a registered hospital");
        hospitalConnections[msg.sender][hospitalAdmin] = true;
        
        emit ConnectionApproved(msg.sender, hospitalAdmin);
        _appendLog(msg.sender, hospitalAdmin, "connection_approved");
    }

    function revokeConnection(address hospitalAdmin) external {
        require(hospitalConnections[msg.sender][hospitalAdmin], "Hospital connection not approved");
        hospitalConnections[msg.sender][hospitalAdmin] = false;

        emit ConnectionRevoked(msg.sender, hospitalAdmin);
        _appendLog(msg.sender, hospitalAdmin, "connection_revoked");
    }

    // --- Private Helpers ---

    function _patientHasCid(address patient, string calldata cid) private view returns (bool) {
        if (keccak256(bytes(recordCID[patient])) == keccak256(bytes(cid))) return true;
        Result[] storage results = patientResults[patient];
        for (uint256 i = 0; i < results.length; i++) {
            if (keccak256(bytes(results[i].cid)) == keccak256(bytes(cid))) return true;
        }
        return false;
    }

    function _appendLog(address patient, address actor, string memory action) private {
        logs.push(AccessLog({
            patient: patient,
            actor: actor,
            timestamp: block.timestamp,
            action: action
        }));
    }
}