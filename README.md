# MedChain

MedChain is a proof-of-concept health-records platform that combines a hospital information system with patient-controlled, encrypted records on Ethereum Sepolia. It is a single web app: everyone uses one sign-in page and is redirected to the workspace for their role.

| Who | Signs in with | Lands on |
|---|---|---|
| Patient | MetaMask wallet | `/patient`: encrypted records, hospital connections, sharing, audit trail |
| Doctor | MetaMask wallet registered by a hospital | `/doctor`: assigned patients, shared records, lab and pharmacy orders |
| Hospital administrator | MetaMask wallet of an approved hospital | `/hospital`: doctors, staff accounts, admissions, patient connections, settings |
| Admission, laboratory, pharmacy staff | Username and password created by the hospital | `/admission`, `/lab`, `/pharmacy` |
| Platform owner | The wallet that deployed the contract | `/owner`: approve or reject hospital registrations |
| New hospital | MetaMask wallet | `/hospital/register`: request registration, then wait for approval |

Roles for wallets are read from the contract at sign-in, so nobody picks their own role. A wallet with several roles (for example a doctor who is also a patient) chooses a workspace after signing in.

## Screenshots

| Patient portal | Patient dashboard |
|---|---|
| ![Patient portal welcome screen](health-dapp/screenshots/patient-portal.png) | ![Patient dashboard with encrypted record upload](health-dapp/screenshots/patient-dashboard.png) |

| Hospital departments | Patient registration |
|---|---|
| ![Hospital department selection](health-dapp/screenshots/hms-departments.png) | ![Hospital patient registration form](health-dapp/screenshots/patient-registration.png) |

## System overview

```text
                    ┌──────────────────────────────────────────┐
                    │ MedChain web app (React + Vite)          │
 Browser ──────────►│ /login → role-based redirect             │
                    │ patient · doctor · hospital · staff ·    │
                    │ owner portals (separately loaded chunks) │
                    └───────────────┬──────────────────────────┘
                                    │ HTTPS/JSON + Bearer session token
                                    ▼
                    ┌──────────────────────────────────────────┐
                    │ MedChain API (Node, server/)             │
                    │ wallet + staff sign-in, role-scoped HMS, │
                    │ encrypted lab files, IPFS upload proxy   │
                    └──────┬───────────────────────┬───────────┘
              reads roles &│connections            │ encrypted envelopes
                           ▼                       ▼
                Ethereum Sepolia            Pinata / IPFS
                MedChain.sol
```

The contract is the source of truth for every permission: hospital approval, doctor membership, hospital–patient connections, and record grants. The API reads those values and never overrides them. Hospital operations data (registrations, appointments, orders, result files) lives on the API server and is scoped to the signed-in user's hospital and role.

## Repository structure

```text
Blockchain/
├── README.md
└── health-dapp/                    # the whole platform
    ├── .env.example                # copy to .env and fill in
    ├── contracts/MedChain.sol      # smart contract
    ├── hardhat.config.cjs          # compiler + local EVM for tests
    ├── scripts/
    │   ├── export-abi.js           # writes src/contract/MedChain.abi.json
    │   └── deploy-contract.js      # deploys to Sepolia, updates .env
    ├── server/
    │   ├── index.js                # entry point
    │   ├── app.js                  # HTTP routing, uploads, static files
    │   ├── auth.js                 # wallet challenge, staff passwords, sessions
    │   ├── chain.js                # read-only contract access + role resolution
    │   ├── hms.js                  # hospital API (role-scoped)
    │   ├── resultFiles.js          # AES-256-GCM encryption of lab files at rest
    │   ├── store.js                # JSON store with atomic writes
    │   └── share.js                # wallet-signed share sessions
    ├── src/
    │   ├── platform/               # sign-in, routing, owner + onboarding pages
    │   ├── patient/                # patient portal and secure record viewer
    │   ├── hospital/               # hospital, doctor and staff workspaces
    │   ├── contract/MedChain.abi.json
    │   ├── config.js
    │   └── fileCrypto.js           # browser encryption and key wrapping
    ├── public/                     # static images and icons
    ├── screenshots/                # UI screenshots
    └── test/
        ├── server/api.test.js      # API authorization tests (fake chain)
        └── contract/               # contract tests + API/contract integration
```

## Core workflows

### Hospital onboarding

1. A hospital administrator signs in with MetaMask, ticking **I'm registering a new hospital**.
2. They submit the hospital name; `requestHospitalRegistration` records it on-chain as pending. Names are unique.
3. The platform owner approves or rejects it in `/owner`.
4. Once approved, the administrator's wallet opens `/hospital`.

### Staff and doctors

1. The administrator registers each doctor's wallet on-chain (`registerDoctor`). A doctor belongs to one hospital at a time; another hospital cannot overwrite them. Removing a doctor (`removeDoctor`) frees them to join elsewhere and immediately ends their sessions.
2. The administrator creates username/password accounts for admission, laboratory and pharmacy staff in **Doctors & Staff**. Usernames are unique and cannot be overwritten. Removing an account signs that person out.

### Admission and connections

1. Admission (or the administrator) registers a patient with demographics and their wallet address.
2. A registered doctor is assigned to the patient.
3. The administrator's wallet sends `requestConnection(patient)`. The request expires after 24 hours.
4. The patient approves or declines it in the patient portal. An approval lasts 24 hours; the patient can revoke it at any time.
5. While the connection is active, the assigned doctor sees the patient and can place orders. The API checks the connection on-chain for every order.

### Doctor workspace

1. The doctor registers a browser encryption key once (`registerProviderPublicKey`). The workspace warns if this browser holds a different key from the one on-chain.
2. Assigned patients with an active connection appear in the dashboard.
3. Records the patient shared with the doctor's wallet open in a protected viewer.
4. Prescriptions go to the pharmacy; lab and imaging requests go to the laboratory.

### Laboratory and pharmacy

The laboratory updates order status, writes a report and attaches an image, PDF or DICOM result file. Files are encrypted at rest on the API server and can be downloaded only by that hospital's lab staff and administrator, the ordering doctor, and the patient. Completing an order sends the result to the doctor and queues a copy for the patient.

The pharmacy updates dispensing status. Every prescription also queues a copy for the patient.

### Patient copies

The patient reviews each copy. Approving one encrypts it in the browser (the actual result file when there is one), uploads it to IPFS, records it on-chain, and shares it with the ordering doctor for 30 days if that doctor has registered an encryption key.

### Patient-controlled sharing

1. The patient uploads an encrypted health record.
2. The patient chooses specific records and a doctor (or picks a doctor from an approved hospital).
3. For each record, the browser wraps that file's key with the doctor's public key.
4. The contract stores the doctor, CID, expiry (at most 30 days), encrypted key bundle, and revocation state.
5. Only that doctor can retrieve and unwrap the bundle while the grant is valid.

## Patient Upload and Doctor-Record Encryption

This section describes the cryptographic data path implemented by the patient portal and smart contract.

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

1. The doctor signs in and registers an encryption public key from the doctor workspace.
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

1. The doctor selects an assigned patient with an active hospital connection in the doctor workspace.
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
- **Pinata/Node server:** Handles encrypted file transport. It never receives the plaintext of a patient upload. Lab result files it stores are encrypted at rest and released only to authorized roles.

### Current limitations

- The doctor private key is stored in browser IndexedDB, not an external hardware wallet or production key-management service.
- Clearing the browser profile, changing browser/device, or losing access to IndexedDB can make the doctor unable to unwrap previously shared key bundles.
- Password-protected file keys depend on the patient remembering the password; the demo has no institutional password recovery or managed key escrow.
- Any IPFS CID can be publicly requested, so ciphertext availability is public even though the plaintext is encrypted.
- IPFS unpinning and blockchain transaction deletion do not work as a general deletion mechanism.
- Browser clipboard, screenshot, download, or compromised-device controls are not substitutes for managed endpoint security.

## Technology stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite (one app, code-split per portal) |
| Wallet integration | MetaMask, ethers.js v6 |
| Blockchain | Solidity 0.8.24, Ethereum Sepolia |
| Contract tooling | Hardhat 2 (compile, local EVM tests) |
| Storage | Pinata SDK, IPFS |
| API | Node.js `http` server |
| Hospital data | JSON file with atomic writes; lab files AES-256-GCM encrypted at rest |
| Authentication | Signed wallet challenges (EIP-191), scrypt staff passwords, server sessions |
| File encryption | AES-256-GCM in the browser |
| Doctor key exchange | P-256 ECDH + HKDF-SHA256 key wrapping |

## Smart contract

| Item | Value |
|---|---|
| Network | Ethereum Sepolia (chain ID `11155111`) |
| Source | `health-dapp/contracts/MedChain.sol` |
| Address | Set by `npm run deploy:sepolia` in `VITE_CONTRACT_ADDRESS` |

This version of the contract is not compatible with earlier deployments. Deploy it before running the platform.

## Prerequisites

- Node.js 22.12 or newer
- MetaMask with Sepolia ETH for each wallet that sends transactions (deployer, hospital administrators, doctors, patients)
- A Pinata account and JWT for IPFS uploads
- Synthetic test data only

## Setup

```bash
cd health-dapp
npm install
cp .env.example .env      # then fill in the values
```

| Variable | Used by | Purpose |
|---|---|---|
| `VITE_CONTRACT_ADDRESS` | browser and API | Deployed contract; written by the deploy script |
| `VITE_PINATA_GATEWAY` | browser | Gateway for downloading encrypted envelopes |
| `SEPOLIA_RPC_URL` | API, deploy | RPC endpoint the server reads the contract through |
| `DEPLOYER_PRIVATE_KEY` | deploy | Funded key; this wallet becomes the platform owner |
| `PINATA_JWT`, `PINATA_GATEWAY`, `UPLOADS_ENABLED` | API | IPFS uploads |
| `RESULT_ENCRYPTION_KEY` | API | Optional 64-hex key for lab files; generated into `.medchain-hms-key` if unset |
| `PORT`, `HOST` | API | Defaults `3000` and `127.0.0.1` |
| `ALLOW_DEMO_RESET` | API | Lets an administrator wipe its own hospital's demo data from Settings |

## Deploy the contract

```bash
npm run deploy:sepolia
```

This compiles the contract, exports the ABI, deploys it with `DEPLOYER_PRIVATE_KEY`, and writes `VITE_CONTRACT_ADDRESS` to `.env`. Restart the API and Vite afterwards.

## Running locally

```bash
# Terminal 1: API on http://127.0.0.1:3000
npm run dev:server

# Terminal 2: web app on http://localhost:5173 (proxies /api to the API)
npm run dev
```

Open http://localhost:5173. Typical first run:

1. Sign in with a new wallet and tick **I'm registering a new hospital**; submit a name.
2. Sign out, sign in with the deployer wallet, and approve the hospital in `/owner`.
3. Sign in with the hospital wallet; register a doctor wallet and create staff accounts.
4. Register a patient, assign the doctor, and send the connection request.
5. Sign in with the patient wallet and approve the hospital.
6. Sign in with the doctor wallet, register the encryption key, and place orders.

Switching MetaMask accounts signs you out, so use one browser profile per wallet if you want several roles open at once.

## Production build

```bash
npm run build
npm start
```

`npm start` serves `dist/` and the API from one process. `VITE_*` values are compiled into the build, so set them before building. Keep `PINATA_JWT`, `DEPLOYER_PRIVATE_KEY` and `RESULT_ENCRYPTION_KEY` on the server only. Put the API behind HTTPS before exposing it beyond localhost.

## Tests

```bash
npm test               # all suites
npm run test:crypto    # browser encryption helpers
npm run test:server    # API authorization rules (fake chain)
npm run test:contract  # contract rules + API against the real contract on a local EVM
npm run lint
```

## API reference

Every `/api/hms/*` route needs `Authorization: Bearer <token>` and is scoped to the caller's hospital and role. Bodies are validated against a fixed field list; hospital, doctor and patient identities are taken from the session and the chain, never from the request.

| Method and path | Roles | Purpose |
|---|---|---|
| `POST /api/auth/challenge` | anyone | Get a single-use message to sign |
| `POST /api/auth/wallet` | anyone | Exchange a signed challenge for a session |
| `POST /api/auth/staff` | anyone | Staff username/password sign-in |
| `GET /api/auth/me` · `POST /api/auth/role` · `/refresh` · `/logout` | signed in | Session info, switch role, re-read roles from chain, sign out |
| `GET/POST /api/hms/staff`, `DELETE /api/hms/staff/:username` | hospital | Manage staff accounts |
| `GET /api/hms/doctors` | hospital staff, doctor | Hospital's doctors, read from the chain |
| `GET/POST /api/hms/patients`, `PATCH /api/hms/patients/:id` | hospital, admission (doctor: read own) | Registrations with on-chain connection state |
| `GET/POST /api/hms/appointments` | hospital, admission (doctor: read own) | Appointments |
| `GET /api/hms/orders` | hospital, doctor, lab, pharmacy | Orders visible to that role |
| `POST /api/hms/orders` | doctor | New lab or pharmacy order (requires active connection) |
| `PATCH /api/hms/orders/:id` | lab, pharmacy | Status and report for that department's orders |
| `POST/GET /api/hms/orders/:id/result-file` | lab (upload); lab, hospital, ordering doctor, patient (download) | Encrypted lab result file |
| `GET /api/hms/patient-copies`, `PATCH /api/hms/patient-copies/:id` | patient | Review own copies, once |
| `GET /api/hms/export` | hospital | Export this hospital's HMS data |
| `POST /api/hms/reset` | hospital | Delete this hospital's HMS data (only with `ALLOW_DEMO_RESET=true`, from localhost) |
| `POST /api/upload` | wallet sessions | Upload an encrypted envelope to IPFS |
| `GET /api/health` | anyone | Health check |

## Security notes

- Sessions last 8 hours and are re-checked against the chain on every request, so a deactivated hospital, removed doctor or deleted staff account loses access mid-session.
- Sign-in attempts are rate limited per IP. Sign-in challenges expire after 5 minutes and work once.
- Lab result files are encrypted with AES-256-GCM before they touch disk. Back up the result key; files cannot be recovered without it.
- The API listens on `127.0.0.1` unless `HOST` is set.
- IPFS content is public ciphertext. Never upload real health data to this demo.

## Troubleshooting

- **Sign-in returns 503:** `VITE_CONTRACT_ADDRESS` is missing or the RPC is unreachable. Deploy the contract and restart the API.
- **"MetaMask is using 0x…":** switch MetaMask back to the signed-in wallet; the app refuses to send transactions from another account.
- **A doctor sees no patients:** the patient must be assigned to that doctor and must have approved the hospital's request within the last 24 hours.
- **A doctor cannot open shared records:** the doctor registered their key in a different browser. Re-register in this browser and ask the patient to share again.
- **Uploads fail:** set a valid `PINATA_JWT` and `UPLOADS_ENABLED=true`, then restart the API.

## Limitations

- The doctor's private key lives in browser IndexedDB; there is no hardware-backed key management or recovery.
- Patients must remember record passwords; there is no recovery or escrow.
- Hospital data is stored in a single JSON file, which suits a demo, not production load.
- Browser-level screenshot and download protections in the record viewer are deterrents, not guarantees.

## Disclaimer

MedChain is an educational testnet demo. It is not a certified medical system. Use synthetic data only.
