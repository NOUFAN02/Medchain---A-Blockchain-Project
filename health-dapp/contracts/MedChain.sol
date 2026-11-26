// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title MedChain
/// @notice Patient-controlled health-record permissions, hospital onboarding,
///         doctor credentialing and hospital-patient connections.
/// @dev The chain is the source of truth for every permission. The off-chain
///      HMS server only reads these values; it never overrides them.
contract MedChain {
    // ---------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------

    enum Action {
        RecordCreated,
        ResultAdded,
        RecordAccessGranted,
        RecordAccessRevoked,
        RecordAccessed,
        WriteAccessGranted,
        WriteAccessRevoked,
        ConnectionRequested,
        ConnectionApproved,
        ConnectionRejected,
        ConnectionRevoked
    }

    struct Result {
        string cid;
        string resultType;
        address provider;
        uint256 timestamp;
    }

    struct AccessLog {
        address actor;
        uint64 timestamp;
        Action action;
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

    struct Connection {
        uint64 requestedAt; // non-zero while a request is pending
        uint64 expiresAt; // non-zero while an approval is (or was) active
    }

    // ---------------------------------------------------------------------
    // Constants
    // ---------------------------------------------------------------------

    uint256 public constant MAX_GRANT_DURATION = 30 days;
    uint256 public constant CONNECTION_REQUEST_TTL = 1 days;
    uint256 public constant CONNECTION_DURATION = 1 days;
    uint256 public constant MAX_NAME_LENGTH = 100;

    // ---------------------------------------------------------------------
    // Storage
    // ---------------------------------------------------------------------

    address public immutable owner;

    mapping(address => string) public recordCID;
    mapping(address => bytes) public providerPublicKeys;
    mapping(address => Result[]) private patientResults;
    mapping(address => mapping(bytes32 => bool)) private patientCids;
    mapping(address => mapping(address => uint256)) private writeAccessExpiry;
    mapping(address => mapping(address => mapping(string => KeyBundle))) private recordKeyBundles;
    mapping(address => AccessLog[]) private patientLogs;

    mapping(address => Hospital) public hospitals;
    mapping(bytes32 => address) public hospitalByNameHash;
    mapping(address => string) public pendingHospitalName;
    address[] private pendingHospitalList;
    mapping(address => uint256) private pendingHospitalIndex; // index + 1

    mapping(address => address[]) private hospitalDoctorsList;
    mapping(address => Doctor) public doctorProfiles;

    mapping(address => mapping(address => Connection)) private connections;
    mapping(address => address[]) private patientHospitals;
    mapping(address => mapping(address => bool)) private patientHospitalSeen;

    // ---------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------

    event RecordCreated(address indexed patient, string cid);
    event ResultAdded(address indexed patient, address indexed provider, string cid, string resultType);
    event RecordAccessUpdated(address indexed patient, address indexed doctor, string cid, uint256 expiresAt);
    event ProviderPublicKeyUpdated(address indexed provider);
    event WriteAccessUpdated(address indexed patient, address indexed provider, uint256 expiresAt);
    event PatientActivity(address indexed patient, address indexed actor, Action action);

    event HospitalRegistrationRequested(address indexed admin, string name);
    event HospitalRegistrationRejected(address indexed admin, string name);
    event HospitalRegistered(address indexed admin, string name);
    event HospitalDeactivated(address indexed admin);
    event DoctorRegistered(address indexed admin, address indexed doctorWallet, string name, string specialty);
    event DoctorRemoved(address indexed admin, address indexed doctorWallet);
    event ConnectionRequested(address indexed patient, address indexed hospitalAdmin);
    event ConnectionApproved(address indexed patient, address indexed hospitalAdmin, uint256 expiresAt);
    event ConnectionRejected(address indexed patient, address indexed hospitalAdmin);
    event ConnectionRevoked(address indexed patient, address indexed hospitalAdmin);

    // ---------------------------------------------------------------------
    // Modifiers
    // ---------------------------------------------------------------------

    modifier onlyOwner() {
        require(msg.sender == owner, "Only the platform owner");
        _;
    }

    modifier onlyActiveHospital() {
        require(hospitals[msg.sender].isActive, "Not a registered hospital");
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    // ---------------------------------------------------------------------
    // Patient records
    // ---------------------------------------------------------------------

    function createRecord(string calldata cid) external {
        require(bytes(cid).length > 0, "CID is required");
        require(bytes(recordCID[msg.sender]).length == 0, "Record already exists");

        recordCID[msg.sender] = cid;
        patientCids[msg.sender][keccak256(bytes(cid))] = true;
        emit RecordCreated(msg.sender, cid);
        _appendLog(msg.sender, msg.sender, Action.RecordCreated);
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
        patientCids[patient][keccak256(bytes(cid))] = true;
        emit ResultAdded(patient, msg.sender, cid, resultType);
        _appendLog(patient, msg.sender, Action.ResultAdded);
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

    function patientHasRecord(address patient, string calldata cid) external view returns (bool) {
        return patientCids[patient][keccak256(bytes(cid))];
    }

    // ---------------------------------------------------------------------
    // Provider write access (capped, revocable)
    // ---------------------------------------------------------------------

    function grantWriteAccess(address provider, uint256 durationSeconds) external {
        require(provider != address(0) && provider != msg.sender, "Invalid provider");
        require(durationSeconds > 0 && durationSeconds <= MAX_GRANT_DURATION, "Invalid duration");
        require(bytes(recordCID[msg.sender]).length > 0, "Patient record not found");

        uint256 expiresAt = block.timestamp + durationSeconds;
        writeAccessExpiry[msg.sender][provider] = expiresAt;
        emit WriteAccessUpdated(msg.sender, provider, expiresAt);
        _appendLog(msg.sender, provider, Action.WriteAccessGranted);
    }

    function revokeWriteAccess(address provider) external {
        writeAccessExpiry[msg.sender][provider] = 0;
        emit WriteAccessUpdated(msg.sender, provider, 0);
        _appendLog(msg.sender, provider, Action.WriteAccessRevoked);
    }

    function checkWriteAccess(address patient, address provider) external view returns (bool) {
        return patient == provider || writeAccessExpiry[patient][provider] > block.timestamp;
    }

    // ---------------------------------------------------------------------
    // File-scoped, doctor-specific record access (the only read path)
    // ---------------------------------------------------------------------

    function registerProviderPublicKey(bytes calldata publicKey) external {
        require(publicKey.length == 65, "Invalid P-256 public key length");
        require(publicKey[0] == 0x04, "Public key must be uncompressed");
        providerPublicKeys[msg.sender] = publicKey;
        emit ProviderPublicKeyUpdated(msg.sender);
    }

    function grantRecordAccess(
        address doctor,
        string calldata cid,
        RecordAccessRequest calldata request
    ) external {
        require(doctor != address(0), "Invalid doctor");
        require(doctor != msg.sender, "Doctor must differ from patient");
        require(request.durationSeconds > 0 && request.durationSeconds <= MAX_GRANT_DURATION, "Invalid duration");
        require(bytes(cid).length > 0 && patientCids[msg.sender][keccak256(bytes(cid))], "Record not found");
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
        _appendLog(msg.sender, doctor, Action.RecordAccessGranted);
    }

    function revokeRecordAccess(address doctor, string calldata cid) external {
        KeyBundle storage bundle = recordKeyBundles[msg.sender][doctor][cid];
        require(bundle.expiresAt > 0, "Record grant not found");
        bundle.revoked = true;
        emit RecordAccessUpdated(msg.sender, doctor, cid, 0);
        _appendLog(msg.sender, doctor, Action.RecordAccessRevoked);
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
        _appendLog(patient, msg.sender, Action.RecordAccessed);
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
        require(bundle.expiresAt > 0, "Record grant not found");
        require(bundle.expiresAt > block.timestamp, "Access expired");
        require(!bundle.revoked, "Access revoked");
        return (bundle.grantId, bundle.ephemeralPublicKey, bundle.encryptedFileKey, bundle.iv, bundle.salt, bundle.expiresAt);
    }

    // ---------------------------------------------------------------------
    // Hospital onboarding (requires platform-owner approval)
    // ---------------------------------------------------------------------

    function requestHospitalRegistration(string calldata name) external {
        uint256 length = bytes(name).length;
        require(length > 0 && length <= MAX_NAME_LENGTH, "Invalid hospital name");
        require(!hospitals[msg.sender].isActive, "Hospital already registered");
        require(pendingHospitalIndex[msg.sender] == 0, "Registration already pending");
        require(bytes(doctorProfiles[msg.sender].name).length == 0, "Doctor wallets cannot register hospitals");
        bytes32 nameHash = keccak256(bytes(name));
        address nameOwner = hospitalByNameHash[nameHash];
        require(nameOwner == address(0) || nameOwner == msg.sender, "Hospital name already taken");

        hospitalByNameHash[nameHash] = msg.sender;
        pendingHospitalName[msg.sender] = name;
        pendingHospitalList.push(msg.sender);
        pendingHospitalIndex[msg.sender] = pendingHospitalList.length;
        emit HospitalRegistrationRequested(msg.sender, name);
    }

    function approveHospital(address admin) external onlyOwner {
        require(pendingHospitalIndex[admin] != 0, "No pending registration");
        string memory name = pendingHospitalName[admin];
        _removePendingHospital(admin);
        hospitals[admin] = Hospital(name, admin, true);
        emit HospitalRegistered(admin, name);
    }

    function rejectHospital(address admin) external onlyOwner {
        require(pendingHospitalIndex[admin] != 0, "No pending registration");
        string memory name = pendingHospitalName[admin];
        _removePendingHospital(admin);
        delete hospitalByNameHash[keccak256(bytes(name))];
        emit HospitalRegistrationRejected(admin, name);
    }

    function deactivateHospital(address admin) external onlyOwner {
        require(hospitals[admin].isActive, "Hospital not active");
        hospitals[admin].isActive = false;
        emit HospitalDeactivated(admin);
    }

    function getPendingHospitals() external view returns (address[] memory admins, string[] memory names) {
        uint256 count = pendingHospitalList.length;
        admins = new address[](count);
        names = new string[](count);
        for (uint256 i = 0; i < count; i++) {
            admins[i] = pendingHospitalList[i];
            names[i] = pendingHospitalName[pendingHospitalList[i]];
        }
    }

    // ---------------------------------------------------------------------
    // Doctor credentialing
    // ---------------------------------------------------------------------

    function registerDoctor(
        string calldata name,
        string calldata specialty,
        address doctorWallet
    ) external onlyActiveHospital {
        uint256 nameLength = bytes(name).length;
        require(nameLength > 0 && nameLength <= MAX_NAME_LENGTH, "Invalid doctor name");
        require(bytes(specialty).length <= MAX_NAME_LENGTH, "Invalid specialty");
        require(doctorWallet != address(0) && doctorWallet != msg.sender, "Invalid doctor wallet");
        require(!hospitals[doctorWallet].isActive && pendingHospitalIndex[doctorWallet] == 0, "Wallet belongs to a hospital");

        Doctor storage existing = doctorProfiles[doctorWallet];
        require(
            existing.wallet == address(0) || existing.hospitalAdmin == msg.sender,
            "Doctor is registered with another hospital"
        );
        if (existing.wallet == address(0)) {
            hospitalDoctorsList[msg.sender].push(doctorWallet);
        }
        doctorProfiles[doctorWallet] = Doctor(name, specialty, doctorWallet, msg.sender);
        emit DoctorRegistered(msg.sender, doctorWallet, name, specialty);
    }

    function removeDoctor(address doctorWallet) external {
        require(doctorProfiles[doctorWallet].hospitalAdmin == msg.sender, "Doctor not in this hospital");
        address[] storage list = hospitalDoctorsList[msg.sender];
        for (uint256 i = 0; i < list.length; i++) {
            if (list[i] == doctorWallet) {
                list[i] = list[list.length - 1];
                list.pop();
                break;
            }
        }
        delete doctorProfiles[doctorWallet];
        emit DoctorRemoved(msg.sender, doctorWallet);
    }

    function getHospitalDoctors(address hospitalAdmin) external view returns (address[] memory) {
        return hospitalDoctorsList[hospitalAdmin];
    }

    // ---------------------------------------------------------------------
    // Hospital <-> patient connections (24h request window, 24h approval)
    // ---------------------------------------------------------------------

    function requestConnection(address patient) external onlyActiveHospital {
        require(patient != address(0) && patient != msg.sender, "Invalid patient");
        connections[patient][msg.sender].requestedAt = uint64(block.timestamp);
        if (!patientHospitalSeen[patient][msg.sender]) {
            patientHospitalSeen[patient][msg.sender] = true;
            patientHospitals[patient].push(msg.sender);
        }
        emit ConnectionRequested(patient, msg.sender);
        _appendLog(patient, msg.sender, Action.ConnectionRequested);
    }

    function approveConnection(address hospitalAdmin) external {
        require(hospitals[hospitalAdmin].isActive, "Not a registered hospital");
        Connection storage connection = connections[msg.sender][hospitalAdmin];
        require(_isPending(connection), "No pending connection request");
        connection.requestedAt = 0;
        connection.expiresAt = uint64(block.timestamp + CONNECTION_DURATION);
        emit ConnectionApproved(msg.sender, hospitalAdmin, connection.expiresAt);
        _appendLog(msg.sender, hospitalAdmin, Action.ConnectionApproved);
    }

    function rejectConnection(address hospitalAdmin) external {
        Connection storage connection = connections[msg.sender][hospitalAdmin];
        require(_isPending(connection), "No pending connection request");
        connection.requestedAt = 0;
        emit ConnectionRejected(msg.sender, hospitalAdmin);
        _appendLog(msg.sender, hospitalAdmin, Action.ConnectionRejected);
    }

    function revokeConnection(address hospitalAdmin) external {
        Connection storage connection = connections[msg.sender][hospitalAdmin];
        require(connection.expiresAt > block.timestamp, "Hospital connection not active");
        connection.expiresAt = 0;
        emit ConnectionRevoked(msg.sender, hospitalAdmin);
        _appendLog(msg.sender, hospitalAdmin, Action.ConnectionRevoked);
    }

    function isConnectionActive(address patient, address hospitalAdmin) public view returns (bool) {
        return hospitals[hospitalAdmin].isActive
            && connections[patient][hospitalAdmin].expiresAt > block.timestamp;
    }

    function getConnection(address patient, address hospitalAdmin)
        external
        view
        returns (uint256 requestedAt, uint256 expiresAt, bool pending, bool active)
    {
        Connection storage connection = connections[patient][hospitalAdmin];
        return (
            connection.requestedAt,
            connection.expiresAt,
            hospitals[hospitalAdmin].isActive && _isPending(connection),
            isConnectionActive(patient, hospitalAdmin)
        );
    }

    function getPatientHospitals(address patient) external view returns (address[] memory) {
        return patientHospitals[patient];
    }

    // ---------------------------------------------------------------------
    // Per-patient audit trail
    // ---------------------------------------------------------------------

    function getPatientLogCount(address patient) external view returns (uint256) {
        return patientLogs[patient].length;
    }

    function getPatientLog(address patient, uint256 index)
        external
        view
        returns (address actor, uint256 timestamp, Action action)
    {
        AccessLog storage log = patientLogs[patient][index];
        return (log.actor, log.timestamp, log.action);
    }

    // ---------------------------------------------------------------------
    // Private helpers
    // ---------------------------------------------------------------------

    function _isPending(Connection storage connection) private view returns (bool) {
        return connection.requestedAt != 0
            && block.timestamp <= uint256(connection.requestedAt) + CONNECTION_REQUEST_TTL;
    }

    function _removePendingHospital(address admin) private {
        uint256 index = pendingHospitalIndex[admin] - 1;
        uint256 lastIndex = pendingHospitalList.length - 1;
        if (index != lastIndex) {
            address moved = pendingHospitalList[lastIndex];
            pendingHospitalList[index] = moved;
            pendingHospitalIndex[moved] = index + 1;
        }
        pendingHospitalList.pop();
        delete pendingHospitalIndex[admin];
        delete pendingHospitalName[admin];
    }

    function _appendLog(address patient, address actor, Action action) private {
        patientLogs[patient].push(AccessLog({
            actor: actor,
            timestamp: uint64(block.timestamp),
            action: action
        }));
        emit PatientActivity(patient, actor, action);
    }
}
