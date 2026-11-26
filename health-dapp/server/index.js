import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PinataSDK } from "pinata";
import { createApp } from "./app.js";
import { createChainReader } from "./chain.js";
import { createResultFileStore, loadResultKey } from "./resultFiles.js";
import { openStore } from "./store.js";

const projectRoot = resolve(import.meta.dirname, "..");
const abi = JSON.parse(await readFile(resolve(projectRoot, "src/contract/MedChain.abi.json"), "utf8"));

const placeholderJwtValues = new Set(["", "******", "***", "changeme", "change-me", "example", "replace-me", "replace_me", "your-pinata-jwt", "your_pinata_jwt", "token", "replace-with-your-pinata-jwt"]);
function hasValidPinataJwt(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  return trimmed.length >= 20 && !placeholderJwtValues.has(trimmed.toLowerCase());
}

const config = {
  port: Number(process.env.PORT || 3000),
  // Loopback by default; set HOST=0.0.0.0 only behind a proxy you control.
  host: process.env.HOST?.trim() || "127.0.0.1",
  contractAddress: process.env.VITE_CONTRACT_ADDRESS?.trim() || "",
  rpcUrl: process.env.SEPOLIA_RPC_URL?.trim() || "https://ethereum-sepolia-rpc.publicnode.com",
  uploadsEnabled: process.env.UPLOADS_ENABLED === "true",
  allowDemoReset: process.env.ALLOW_DEMO_RESET === "true",
  distDirectory: resolve(projectRoot, "dist"),
};

const pinataJwt = process.env.PINATA_JWT?.trim();
const pinata = hasValidPinataJwt(pinataJwt)
  ? new PinataSDK({ pinataJwt, ...(process.env.PINATA_GATEWAY ? { pinataGateway: process.env.PINATA_GATEWAY } : {}) })
  : null;

const store = await openStore(resolve(projectRoot, ".medchain-hms-store.json"));
const key = await loadResultKey({
  envValue: process.env.RESULT_ENCRYPTION_KEY,
  keyFilePath: resolve(projectRoot, ".medchain-hms-key"),
});
const files = createResultFileStore({ directory: resolve(projectRoot, ".medchain-hms-results"), key });
const migrated = await files.migratePlaintext(Object.values(store.data.orders));
if (migrated) console.log(`Encrypted ${migrated} lab result file(s) left in plaintext by the previous version.`);
await store.save();

const chain = createChainReader({ rpcUrl: config.rpcUrl, contractAddress: config.contractAddress, abi });
if (!config.contractAddress) {
  console.warn("VITE_CONTRACT_ADDRESS is not set: sign-in and HMS routes will return 503 until it is configured.");
} else {
  chain.getOwner()
    .then((owner) => console.log(`MedChain contract ${config.contractAddress} OK (platform owner ${owner}).`))
    .catch((error) => console.warn(`WARNING: ${error.message}`));
}

const { server } = createApp({ store, chain, files, pinata, config });
server.listen(config.port, config.host, () => {
  console.log(`MedChain API listening on http://${config.host}:${config.port}`);
});
