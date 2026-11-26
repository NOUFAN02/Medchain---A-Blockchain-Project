import abi from "./contract/MedChain.abi.json";

// The ABI is generated from contracts/MedChain.sol by `npm run compile`, so it
// always matches the deployed contract source.
export const CONTRACT_ABI = abi;

// Single source of truth: VITE_CONTRACT_ADDRESS in .env (written by `npm run deploy:sepolia`).
export const CONTRACT_ADDRESS = (import.meta.env.VITE_CONTRACT_ADDRESS || "").trim();
export const PINATA_GATEWAY = import.meta.env.VITE_PINATA_GATEWAY || "gateway.pinata.cloud";
export const SEPOLIA_CHAIN_ID = 11155111;

// Mirrors the MedChain.Action enum.
export const ACTION_NAMES = [
  "record_created",
  "result_added",
  "record_access_granted",
  "record_access_revoked",
  "record_accessed",
  "write_access_granted",
  "write_access_revoked",
  "connection_requested",
  "connection_approved",
  "connection_rejected",
  "connection_revoked",
];
