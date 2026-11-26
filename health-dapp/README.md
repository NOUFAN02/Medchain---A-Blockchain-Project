# MedChain platform

This folder is the whole MedChain platform: the smart contract, the API server, and the single web app that serves patients, doctors, hospital administrators, hospital staff and the platform owner.

See the [repository README](../README.md) for the architecture, setup, deployment, workflows and API reference.

Quick start:

```bash
npm install
cp .env.example .env        # fill in the values
npm run deploy:sepolia      # compile, deploy, write VITE_CONTRACT_ADDRESS
npm run dev:server          # API on http://127.0.0.1:3000
npm run dev                 # web app on http://localhost:5173
npm test                    # crypto, API and contract tests
```

Testnet demo only. Use synthetic data.
