# MedChain testnet demo

MedChain is a React/Vite wallet-connected demo with Patient, Doctor, and Lab workspaces, browser-encrypted sample uploads, and on-chain audit events. It is designed for Sepolia and **synthetic data only**. It is not a medical-record system and is not suitable for real patient information.

## Features

- MetaMask wallet connection on Ethereum Sepolia
- Patient, doctor, and laboratory workspace selection
- Smart-contract patient-record creation
- CID and result registration with `addResult`
- On-chain read/write access grants and revocation
- Doctor-specific ECDH file-key sharing
- Browser-side AES-256-GCM file encryption
- Contract result and audit-log retrieval

## Deployment Details

| Item | Value |
|---|---|
| Test network | Ethereum Sepolia |
| Chain ID | `11155111` |
| Smart contract | `MedChain` |
| Contract source | `contracts/MedChain.sol` |
| Contract address | `0x1e00fd0Aa083f1f0B2ED78a0f2abBBB33EdA987d` |

Sepolia explorer:

```text
https://sepolia.etherscan.io/address/0x1e00fd0Aa083f1f0B2ED78a0f2abBBB33EdA987d
```

## Screenshots

### Hospital departments

![Hospital departments landing page](screenshots/hms-departments.png)

### Patient wallet portal

![Patient wallet portal and designation selection](screenshots/patient-portal.png)

### Patient dashboard

![Connected patient dashboard](screenshots/patient-dashboard.png)

### Patient registration

![Hospital patient registration and reception](screenshots/patient-registration.png)

## Requirements

- Node.js 22.12 or later
- npm
- MetaMask configured for Sepolia with test ETH
- A deployed Sepolia contract compiled from `contracts/MedChain.sol`
- A Pinata JWT only if uploads are enabled

The previously configured Sepolia contract is unverified and rejects patient record creation with `No write access`. The replacement source in `contracts/MedChain.sol` allows patients to create their own record and add their own encrypted files; other providers still need patient-granted write permission. Deploy this replacement and configure its new address before uploading. The old deployed contract cannot be edited in place.

## Local setup

1. Install packages:

   ```sh
   npm install
   ```

2. Copy `.env.example` to `.env`.
3. Verify `VITE_CONTRACT_ADDRESS` and `VITE_PINATA_GATEWAY`. `VITE_` values are public and compiled into browser assets.
   `VITE_CONTRACT_ADDRESS` must be the address of a deployment made from `contracts/MedChain.sol`; the old unverified deployment does not have the patient upload behavior.
4. For encrypted demo uploads, set `PINATA_JWT` in `.env` to a real JWT value and set `UPLOADS_ENABLED=true`. Placeholder values such as `******` or `changeme` are treated as unset to avoid broken upload attempts. This JWT is read only by the Node server. Do not commit `.env`. Restart the API server after changing `.env`; an inherited `PINATA_JWT` environment variable takes precedence over the file.
5. Start the API/static server and Vite in separate terminals:

   ```sh
   npm run dev:server
   npm run dev
   ```

   Open the Vite URL shown in the terminal. Vite proxies `/api` requests to the local server on port 3000.

Uploads are disabled by default. With uploads disabled, wallet and contract screens can still be explored, but patient file uploads will fail with a setup message.

## Deploy the replacement contract

The contract has no constructor arguments. In Remix, create a file from `contracts/MedChain.sol`, compile it with Solidity 0.8.24 or later, select Injected Provider - MetaMask with Sepolia selected, and deploy `MedChain`. Confirm the deployed source on Sepolia Etherscan, then set `VITE_CONTRACT_ADDRESS` in `.env` to the new address and restart Vite/rebuild the frontend. Never use the old contract address for patient uploads.

An encrypted file that reached IPFS before a registration revert is not registered with the new contract. The demo keeps file keys only in browser memory, so upload the original file again after updating the contract address and reloading the app.

To deploy the already compiled replacement bytecode locally, put a funded Sepolia deployer private key and RPC URL in `.env`, then run:

```sh
npm run deploy:sepolia
```

The command updates `VITE_CONTRACT_ADDRESS` in `.env`. Restart the Vite process after deployment. Use a throwaway deployment wallet, never commit its private key, and fund it only for this demo.

## Production build and run

```sh
npm run lint
npm run build
npm start
```

The Node server serves the production `dist` directory and provides `/api/health`, `/api/upload`, and `/api/share/*`. Set `PORT` and the required environment variables in the Node host's environment. Set `VITE_CONTRACT_ADDRESS` and `VITE_PINATA_GATEWAY` **at build time**. Keep `PINATA_JWT` server-side only. The host must run a long-lived Node process; static-only hosting does not provide the API.

The upload API is public when enabled. It accepts only the app's encrypted file envelope, limits uploads to 5 MB, and applies a basic per-process request limit. This is not user authentication or robust distributed abuse control. Keep uploads disabled unless needed, configure provider-side spending limits, and use host-level rate limiting before exposing uploads publicly.

## Privacy and safety

- Use synthetic test files and test wallets only. Never upload real medical records or identifying information.
- Never enter real names, dates of birth, medical records, or other identifying or sensitive data.
- File contents are encrypted in the browser with AES-256-GCM before upload. The server and IPFS receive encrypted envelopes, but CIDs, wallet addresses, transaction history, timestamps, and file type/result metadata on-chain may remain observable.
- The patient's file keys are held in browser memory and are cleared on reload or wallet change. Key backup and recovery are not available in the UI; losing the session key means losing access to encrypted files.
- Patient-to-doctor sharing is CID-scoped and on-chain. The doctor registers a P-256 ECDH public key, and the patient wraps each selected AES file key with that key plus a fresh ephemeral key. The contract stores the encrypted bundle, expiry, and grant state; there is no share-link or relay payload.
- A wallet address is not proof of a real clinician identity. Independently verify provider credentials and the displayed wallet address before granting access.
- Record grants may last up to 30 days in the demo contract. Revocation prevents future bundle retrieval, but cannot revoke files or plaintext already downloaded by the doctor.
- Encryption does not make the app compliant or suitable for real medical information. The demo does not implement clinical-role authentication, a production recovery system, or revocation of previously shared plaintext/keys.
- Patient uploads are encrypted in the browser and then sent to the configured upload service. The first file creates the patient's on-chain record, and each file is registered with the contract's `addResult` method. If the deployed contract does not allow the connected patient wallet to call `addResult`, the encrypted file may already be on IPFS while registration fails; the UI retains its CID and offers a registration retry for that browser session.
- `contracts/MedChain.sol` permits `createRecord` for the caller's own wallet and permits that patient to call `addResult` for themselves. A different provider can add results only while the patient-granted write permission is active. Existing old deployments are immutable; changing the source requires a new deployment and updating `VITE_CONTRACT_ADDRESS`.
- Lab result submission remains disabled. A contract write permission alone does not give the patient a decryption key for a provider-uploaded result.
- This does not re-encrypt files uploaded before this change. Previously published plaintext IPFS files may remain accessible even if unpinned.
- Choose a Patient, Doctor, or Lab designation before connecting a wallet. This is a UI workflow, not role authentication.
- Patients can label results locally and select individual records for a consultation. Only selected file keys are included in the encrypted doctor bundle; the contract's existing wallet-wide read permission is not used for this file-scoped transfer. Labels are visible to the doctor only when included in the approved encrypted bundle.
- A doctor can save any file key or plaintext they receive. No browser UI or session expiry can take an already delivered copy back.
- Rotate any Pinata JWT that was previously placed in frontend code, a repository, or a public build.

## Project layout

- `src/App.jsx` — dashboard, wallet workflows, and contract interactions
- `src/config.js` — public frontend configuration and contract ABI
- `src/fileCrypto.js` — browser-side file encryption primitives
- `contracts/MedChain.sol` — replacement patient/provider record contract source
- `server.js` — static production server and server-side Pinata upload proxy
- `vite.config.js` — development server proxy for `/api`
