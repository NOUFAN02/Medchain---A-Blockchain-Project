# MedChain HMS

MedChain HMS is a proof-of-concept hospital information system and patient-controlled health-record platform. It combines a React-based Hospital Information System, a separate patient and provider DApp, browser-side encryption, IPFS storage through Pinata, and an Ethereum Sepolia smart contract.


## Highlights

- Department-based HMS landing page
- Admission and patient registration workflow
- Doctor accounts with wallet-linked authentication
- 24-hour hospital connection requests
- Patient approval and cancellation of hospital connections
- Doctor prescription and laboratory-order workflows
- Laboratory result-file uploads for images, PDF, DICOM, and binary formats
- Pharmacy prescription processing and dispensing status
- Patient copies of prescriptions and laboratory results
- Patient approval before selected copies are added to the blockchain workflow
- CID-scoped, file-specific record sharing with doctors
- Browser-side AES encryption and doctor-specific ECDH key wrapping
- On-chain access grants, expiry, revocation, and audit events
- Professional responsive UI for desktop and mobile

## System Overview

```text
┌───────────────────────────┐       ┌────────────────────────────┐
│ MedChain Patient DApp    │       │ MedChain Hospital HIS      │
│ React + Vite             │       │ React + Vite               │
│ Port 5174                │       │ Port 5173                  │
└─────────────┬─────────────┘       └──────────────┬─────────────┘
              │                                   │
              └───────────────┬───────────────────┘
                              │ HTTP / JSON
                              ▼
               ┌──────────────────────────────┐
               │ Shared Node API             │
               │ Port 3000                   │
               │ HMS state, auth, orders,    │
               │ uploads, patient copies     │
               └──────────────┬───────────────┘
                              │
             ┌────────────────┼────────────────┐
             ▼                                 ▼
      Ethereum Sepolia                  Pinata / IPFS
      MedChain.sol                      Encrypted files
```

The HIS is the operational interface for hospital staff. Admission registers patients, doctors are assigned during the connection workflow, and clinical departments manage orders and results. The patient DApp gives patients control over hospital connections and encrypted-record sharing.

## Repository Structure

```text
Blockchain/
├── README.md
├── health-dapp/
│   ├── contracts/
│   │   └── MedChain.sol
│   ├── scripts/
│   │   └── deploy-contract.js
│   ├── src/
│   │   ├── App.jsx              # Patient/provider DApp
│   │   ├── SecureViewer.jsx     # Protected record viewer
│   │   ├── CenterNotification.jsx
│   │   ├── fileCrypto.js        # Encryption and key-wrapping logic
│   │   └── config.js
│   ├── server.js                # HMS API, static server, and upload proxy
│   ├── package.json
│   └── .env.example
└── medchain-HIS/
    ├── src/
    │   ├── App.jsx              # HIS navigation and wallet integration
    │   ├── HMSModules.jsx       # Department workflows
    │   └── config.js
    ├── package.json
    └── .env.example
```

## Core Workflows

### Admission and Connections

1. Admission staff registers a patient with demographics and an Ethereum wallet address.
2. The patient registration is available in the HMS connection section.
3. Admission selects a registered doctor and sends a hospital/doctor connection request.
4. The patient approves or cancels the request in the patient portal.
5. Connection approval expires after 24 hours.
6. Approved connections determine which assigned doctors can work with the patient's HMS data.

### Doctor Workspace

1. The doctor signs in with the HMS-created username and password, then connects the matching MetaMask wallet.
2. Approved and assigned patients appear in the doctor dashboard.
3. The doctor can review patient-shared encrypted records and create clinical orders.
4. Prescriptions are sent to Pharmacy.
5. Laboratory tests and imaging requests are sent to Laboratory.
6. Completed lab results become available to the doctor immediately and also create a patient-copy request.

### Laboratory and Pharmacy

The laboratory can attach an image, PDF, DICOM, or binary result file to a lab order. The result is delivered to the doctor without waiting for patient approval. A copy is also presented to the patient as an approval request before it enters the patient's blockchain workflow.

The pharmacy receives the doctor's prescription or medicine list and can update its dispensing status. A copy goes to the patient for review and optional blockchain approval.

### Patient-Controlled Sharing

1. The patient uploads an encrypted health record.
2. The doctor registers an encryption public key on the deployed contract.
3. The patient chooses specific records and a doctor.
4. For every selected record, the patient wraps a fresh or existing file key with the doctor's public key.
5. The contract records the doctor, CID, expiry, encrypted key bundle, and revocation state.
6. Only the authorized doctor can retrieve and decrypt the corresponding record bundle while the grant remains valid.

## Patient Upload and Doctor-Record Encryption

This section describes the actual cryptographic data path implemented by the patient DApp and smart contract.

### What happens when a patient uploads a record

```text
Original file
    │
    ▼ Browser Web Crypto API
Random 256-bit AES-GCM file key
    │
    ├── Encrypts file bytes, filename, and content type
    │
    ▼
Password-based backup wrapper
PBKDF2-SHA256, 600,000 iterations, random salt
    │
    ▼
MedChain Encrypted File Envelope (.medchain)
    │
    ▼ POST /api/upload
IPFS / Pinata
    │
    ▼ returns CID
Patient signs Ethereum transactions
    │
    ├── createRecord(CID)     for the first record
    └── addResult(patient, CID, record type)
    │
    ▼
Sepolia smart-contract metadata and audit event
```

1. The patient selects a file and enters a record password of at least 12 characters.
2. `encryptFile()` generates a new random 256-bit AES-GCM key for that file.
3. It generates a random 12-byte AES-GCM IV and combines the original filename, MIME type, and file bytes into the encrypted plaintext.
4. The browser encrypts the file and stores the encrypted result inside a versioned MedChain envelope.
5. The envelope begins with the `MCDF` magic value and contains its version, file IV, password salt, wrapped-key IV, and password-wrapped file key.
6. The file key itself is wrapped with a separate AES-GCM key derived from the patient's password using PBKDF2-SHA256 with a random 16-byte salt and 600,000 iterations.
7. The plaintext original file never leaves the browser in readable form.
8. The browser uploads only the encrypted envelope to `/api/upload`; the Node server forwards it to Pinata and returns the IPFS CID.
9. The patient signs MetaMask transactions to create the root record and/or register the CID as an on-chain `Result`.
10. The smart contract stores the CID, result type, provider, timestamp, and audit metadata. The blockchain does not receive the plaintext record or file password.

The password is used locally to unlock the file key. It is not sent to the API, Pinata, or smart contract.

### What happens when the patient sends a record to a doctor

```text
Encrypted record CID on IPFS
    │
    ▼ Patient browser downloads encrypted envelope
Patient password unlocks the file's AES-256 key
    │
    ▼ Patient requests the doctor's registered P-256 public key
Doctor public key from MedChain smart contract
    │
    ▼ Generate fresh P-256 ephemeral key pair
ECDH shared secret
    │
    ▼ HKDF-SHA256 + binding data
AES-GCM wraps the file key
    │
    ▼
Doctor, CID, expiry, salt, IV, ephemeral public key,
and encrypted file key are sent in a transaction
    │
    ▼
Doctor retrieves and unwraps the key locally
Doctor AES-GCM decrypts the encrypted IPFS record
    │
    ▼ Protected SecureViewer
```

Doctor setup:

1. The doctor opens the doctor workspace and registers an encryption public key.
2. The browser creates a P-256 ECDH key pair.
3. The private key is stored locally in the browser's IndexedDB key database for the doctor wallet.
4. The 65-byte uncompressed public key is registered in `MedChain.sol` by calling `registerProviderPublicKey`.
5. The public key proves which doctor can unwrap matching key bundles but does not authenticate the doctor's real-world medical identity.

Patient sharing:

1. The patient selects one or more CIDs in the Consultation Sharing view.
2. The patient enters the record password, which is used only in the browser to unlock each file key.
3. The patient downloads the encrypted envelope from the Pinata gateway and extracts the file key from it.
4. The patient fetches the selected doctor's registered P-256 public key from the contract.
5. The browser generates a fresh P-256 ephemeral key pair and a random 32-byte salt.
6. It derives a shared secret through P-256 ECDH, then derives an AES-GCM wrapping key with HKDF-SHA256.
7. The derived key input includes a binding string of the patient wallet, doctor wallet, and CID. The binding prevents reuse of the bundle for a different patient, doctor, or record.
8. The browser encrypts the random AES-256 file key with that wrapping key and a random 12-byte IV.
9. A transaction calls `grantRecordAccess(doctor, cid, request)`.
10. The contract stores only the ephemeral public key, encrypted file key, IV, salt, expiry, and grant state for that patient/doctor/CID tuple.

Doctor access:

1. The doctor supplies the patient wallet address in the doctor workspace.
2. The doctor frontend calls `checkRecordAccess(patient, doctor, cid)` for each candidate CID.
3. The contract must confirm that the grant is unrevoked and unexpired.
4. The doctor retrieves the matching key bundle with `getKeyBundle`.
5. The doctor's browser uses its IndexedDB private key and the patient's wallet, doctor wallet, CID, ephemeral public key, salt, and IV to reproduce the wrapping key and unwrap the AES file key.
6. The doctor fetches the ciphertext envelope from IPFS and uses AES-GCM locally to decrypt it.
7. The plaintext remains only in the doctor's browser and is displayed in the protected record viewer.
8. Calling `logRecordAccess` creates an on-chain audit entry when the doctor opens the record.

### Revocation and expiry

The patient can call `revokeRecordAccess` for the selected doctor and CID, or the grant can expire after the chosen duration, which is limited to 30 days. These controls stop the doctor from obtaining the key bundle through the contract after revocation or expiry.

Revocation is a server-and-blockchain access-control change, not evidence that previously viewed or downloaded plaintext has been deleted from a compromised device or third-party storage.

### Important security boundaries

- **Encryption layer:** AES-256-GCM encrypts file contents, filename, and MIME metadata.
- **Password protection:** PBKDF2-SHA256 with 600,000 iterations wraps the local file key.
- **Doctor key transfer:** P-256 ECDH and HKDF-SHA256 wrap each file key for a specific doctor and CID.
- **Blockchain layer:** Stores access metadata and encrypted key bundles, not the original file or plaintext key.
- **IPFS layer:** Stores the encrypted file envelope, identified by CID.
- **Browser:** Holds the password-unlocked file key and doctor private key only as implemented by the current demo.
- **Pinata/Node server:** Handles encrypted file transport and HMS result delivery; it does not receive the original plaintext record from the patient upload.

### Current limitations

- The doctor private key is stored in browser IndexedDB, not an external hardware wallet or production key-management service.
- Clearing the browser profile, changing browser/device, or losing access to IndexedDB can make the doctor unable to unwrap previously shared key bundles.
- Password-protected file keys depend on the patient remembering the password; the demo has no institutional password recovery or managed key escrow.
- Any IPFS CID can be publicly requested, so ciphertext availability is public even though the plaintext is encrypted.
- IPFS unpinning and blockchain transaction deletion do not work as a general deletion mechanism.
- Browser clipboard, screenshot, download, or compromised-device controls are not substitutes for managed endpoint security.

## Technology Stack

| Layer | Technology |
|---|---|
| Frontends | React 19, Vite |
| Wallet integration | MetaMask, ethers.js v6 |
| Blockchain | Solidity 0.8.24, Ethereum Sepolia |
| Storage | Pinata SDK, IPFS |
| Shared API | Node.js HTTP server |
| Local HMS data | JSON file persistence |
| File encryption | AES-256-GCM in the browser |
| Doctor key exchange | P-256 ECDH-style key wrapping |
| Styling | Custom responsive CSS with SVG icons |

## Deployed Smart Contract

| Item | Value |
|---|---|
| Network | Ethereum Sepolia |
| Chain ID | `11155111` |
| Contract | `MedChain` |
| Address | [`0x1e00fd0Aa083f1f0B2ED78a0f2abBBB33EdA987d`](https://sepolia.etherscan.io/address/0x1e00fd0Aa083f1f0B2ED78a0f2abBBB33EdA987d) |
| Solidity source | `health-dapp/contracts/MedChain.sol` |

## UI Screenshots

### Hospital departments

![Hospital departments landing page](health-dapp/screenshots/hms-departments.png)

### Patient wallet portal

![Patient wallet portal and designation selection](health-dapp/screenshots/patient-portal.png)

### Patient dashboard

![Connected patient dashboard](health-dapp/screenshots/patient-dashboard.png)

### Patient registration

![Hospital patient registration and reception](health-dapp/screenshots/patient-registration.png)

## Prerequisites

Install:

- Node.js 22.12 or later
- npm
- MetaMask
- Sepolia test ETH for contract and wallet transactions
- A deployed `MedChain` contract from `health-dapp/contracts/MedChain.sol`
- A Pinata account and JWT if encrypted uploads are enabled

Recommended browser setup:

1. Add the MetaMask extension.
2. Enable the Sepolia test network.
3. Fund throwaway demo wallets with Sepolia ETH.
4. Use synthetic names, files, addresses, and medical data only.

## Initial Setup

### 1. Configure the patient DApp

```powershell
cd e:\Blockchain\health-dapp
npm install
Copy-Item .env.example .env
```

Edit `health-dapp/.env`:

```dotenv
VITE_CONTRACT_ADDRESS=0x1e00fd0Aa083f1f0B2ED78a0f2abBBB33EdA987d
VITE_PINATA_GATEWAY=your-pinata-gateway-domain

SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
DEPLOYER_PRIVATE_KEY=your-funded-sepolia-private-key
PINATA_JWT=your-pinata-jwt
PINATA_GATEWAY=your-pinata-gateway-domain
UPLOADS_ENABLED=true
PORT=3000
```

Never commit `.env`. Values prefixed with `VITE_` are included in browser bundles and must be treated as public. Keep private keys and `PINATA_JWT` server-side only.

### 2. Configure the HIS

```powershell
cd e:\Blockchain\medchain-HIS
npm install
Copy-Item .env.example .env
```

Configure the deployed contract address:

```dotenv
VITE_CONTRACT_ADDRESS=0xYourNewMedChainContractAddress
VITE_API_URL=http://localhost:3000
VITE_PATIENT_PORTAL_URL=http://localhost:5174
```

If local development ports are unchanged, the HIS and patient DApp can use their default API and patient-portal values.

## Deploy the Smart Contract

The contract source has no constructor arguments.

### Option A: Remix IDE

1. Open `health-dapp/contracts/MedChain.sol`.
2. Compile using Solidity 0.8.24 or later.
3. Select MetaMask / Injected Provider.
4. Choose Sepolia.
5. Deploy `MedChain.sol`.
6. Copy the deployed address into both frontends' `.env` files.
7. Restart Vite after changing either address.

### Option B: Deployment Script

From `health-dapp`:

```powershell
npm run deploy:sepolia
```

This requires a funded throwaway deployment wallet. Never commit the private key. The script updates the patient frontend contract configuration.

If the ABI and deployed bytecode differ, contract calls may return ABI-decoding errors. Deploy a new contract from the current source rather than trying to modify a previously deployed contract.

## Running Locally

Start three processes in separate PowerShell terminals.

### Terminal 1: Shared API

```powershell
cd e:\Blockchain\health-dapp
npm start
```

API base: `http://localhost:3000`

Health check:

```powershell
curl http://localhost:3000/api/health
```

### Terminal 2: Patient DApp

```powershell
cd e:\Blockchain\health-dapp
npm run dev
```

Open the URL printed by Vite, normally:

```text
http://localhost:5174
```

### Terminal 3: Hospital HIS

```powershell
cd e:\Blockchain\medchain-HIS
npm run dev
```

Open:

```text
http://localhost:5173
```

## Development Workflow

### Build both frontends

```powershell
cd e:\Blockchain\health-dapp
npm run lint
npm test
npm run build

cd e:\Blockchain\medchain-HIS
npm run lint
npm run build
```

### Serve production assets and API

Build the patient DApp first, then run its Node server:

```powershell
cd e:\Blockchain\health-dapp
npm run build
npm start
```

The Node server can serve `health-dapp/dist` and the `/api` routes. The HIS production build is separate and should be deployed with `VITE_API_URL` and `VITE_PATIENT_PORTAL_URL` supplied at build time.

## API Reference

The following endpoints are the main project routes.

### Health and Uploads

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | API status and upload availability |
| POST | `/api/upload` | Upload a browser-encrypted file envelope |
| POST | `/api/hms/orders/:orderId/result-file` | Upload an HMS laboratory result file |
| GET | `/api/hms/orders/:orderId/result-file` | Retrieve a stored laboratory result file |

### Doctors and Authentication

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/hms/doctor-accounts` | Create a doctor account |
| POST | `/api/hms/doctor-login` | Authenticate a doctor |

### Patients and Connections

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/hms/patients` | Register a patient |
| GET | `/api/hms/patients` | List filtered HMS patients |
| PATCH | `/api/hms/patients/status` | Approve, reject, or revoke connection state |
| PATCH | `/api/hms/patients/:mrn` | Update a patient registration |

### Clinical Orders and Copies

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/hms/orders` | Create prescription or laboratory order |
| GET | `/api/hms/orders` | List orders |
| PATCH | `/api/hms/orders/:orderId` | Update order status or result |
| POST | `/api/hms/patient-copies` | Create a patient copy request |
| GET | `/api/hms/patient-copies` | List patient copy requests |
| PATCH | `/api/hms/patient-copies/:copyId` | Approve or reject a patient copy |
| POST | `/api/hms/reset` | Reset HMS demo data |

The `/api/share/*` endpoints provide short-lived temporary encrypted record-sharing sessions. Share sessions expire after a limited lifetime.

## Local Persistence

By default, the API persists demo HMS state in:

```text
health-dapp/.medchain-hms-store.json
```

Laboratory result files are stored under:

```text
health-dapp/.medchain-hms-results/
```

These generated files should not be committed unless explicitly required for a controlled sample dataset. The repository's `.gitignore` rules exclude dependencies, environment files, builds, logs, and local IDE files; verify before committing that no uploaded sample or persistent patient data has been added.

## Connection and Record Lifetimes

- HMS connection requests and approved hospital connections expire after 24 hours.
- Record-access grants are limited by the contract implementation and may be valid for up to 30 days.
- Patient copy approvals are tracked in the HMS API and patient workflow.
- Temporary browser-to-browser share sessions expire after their configured short lifetime.
- Revocation blocks future contract key-bundle retrieval but cannot remove content that has already been viewed or saved externally.

## Security and Privacy

This repository implements several research-oriented privacy controls, but it must not be presented as production healthcare software.

- Use synthetic patient and medical data only.
- Patient files are encrypted in the browser before IPFS upload.
- Wallet addresses, CIDs, timestamps, grant metadata, and smart-contract events may remain publicly observable.
- IPFS and public blockchains are permanent storage systems; encryption is not deletion.
- Doctor authentication in the HIS currently combines demo credentials with wallet identity and should not be treated as clinical-grade authentication.
- UI role selection is a workflow designation, not cryptographic role authorization.
- Local HMS state is not an authoritative medical database or audit system.
- Browser key storage is not a production key-recovery solution.
- The secure viewer restricts common browser actions but cannot guarantee protection against screenshots, external recording, modified clients, or compromised devices.
- A wallet address does not establish the real-world identity or credentials of a patient, doctor, hospital, or lab.
- Deploy behind HTTPS, authentication, authorization, secure secret management, database controls, and audited rate limiting before adapting any part of the system for real use.

Do not enter real names, dates of birth, insurance details, diagnoses, medication histories, laboratory reports, or other sensitive health information.

## Troubleshooting

### Contract ABI or address mismatch

Symptoms include deferred ABI-decoding errors, missing function results, or calls reverting unexpectedly.

1. Confirm the deployed contract is compiled from the current `contracts/MedChain.sol`.
2. Update `VITE_CONTRACT_ADDRESS` in both frontends.
3. Restart both Vite processes.
4. Do not use old contracts as replacements for deployed source.

### MetaMask shows the wrong network

Switch to Sepolia Chain ID `11155111`, then reconnect the wallet.

### Uploads are disabled

Check:

```text
GET http://localhost:3000/api/health
```

The `uploadsEnabled` result should be `true`. Verify that `UPLOADS_ENABLED=true` and a real `PINATA_JWT` are active in the API process environment. Restart the API after changing values.

### HIS and patient UI cannot communicate

Confirm that:

- The Node API is running on port 3000.
- The HIS uses the same `VITE_API_URL` value.
- The patient portal URL is correct.
- Browser origin and CORS settings permit local development ports.

### Doctor cannot see granted records

Confirm:

1. The doctor public key is registered on the contract.
2. The patient granted access for the specific CID.
3. The grant is not revoked or expired.
4. HIS and patient DApp are using the same contract address.
5. The correct patient and doctor wallets are selected.

### Expired or cancelled connection remains visible

Refresh the patient and HMS lists and confirm that the API connection status is synchronized. The patient UI also applies local cancellation fallback state while a contract response or deployed ABI may be inconsistent.

## Production Checklist

Before adapting the prototype beyond a demonstration:

- Replace demo JSON/HMS storage with a secured database and migrations.
- Add server-side identity, RBAC, session management, MFA, and audit controls.
- Use a production blockchain RPC provider and governance-tested contracts.
- Move secret and deployer-key management to a vault or CI secret store.
- Add robust encryption-key backup, recovery, and rotation.
- Pin and manage IPFS data with lifecycle and deletion policies.
- Add full backups, disaster recovery, monitoring, and incident response.
- Implement formal privacy, consent, and compliance controls.
- Conduct threat modeling, security review, smart-contract audit, and penetration testing.
- Add automated tests for cryptography, API routes, access-control rules, and clinical workflows.
- Ensure all production UI copy and workflows comply with applicable healthcare regulations.

## Testing Scope

The patient DApp includes a Node test runner for file-cryptography behavior. Frontend production builds are available through:

```powershell
npm run build
```

For a credible research evaluation, also test:

- Contract deployment and Sepolia transaction confirmation
- Patient record creation
- Hospital connection expiry and cancellation
- File-specific access grant and revocation
- Doctor key registration and record decryption
- Laboratory upload, delivery, and patient copy approval
- Prescription creation and pharmacy status updates
- API persistence and reset behavior
- Desktop and mobile UI rendering

## Limitations

This project intentionally demonstrates selected enterprise patterns rather than implementing a complete clinical system. Current limitations include local demo persistence, UI-level doctor authentication, limited automated tests, temporary result-file storage, browser-held decryption keys, no clinical terminology standards, no production HL7/FHIR interoperability, and no regulatory certification.

## Disclaimer

All names, addresses, records, laboratory orders, prescriptions, and test files shown in demonstration workflows should be considered synthetic. Do not use this software for diagnosis, treatment, prescription decisions, emergency care, or real-world health-data processing.
