// Deploys contracts/MedChain.sol to Sepolia. Run `npm run deploy:sepolia`,
// which compiles first. The deployer wallet becomes the platform owner that
// approves hospital registrations.
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ethers } from "ethers";

const root = resolve(import.meta.dirname, "..");
const rpcUrl = process.env.SEPOLIA_RPC_URL?.trim() || "https://ethereum-sepolia-rpc.publicnode.com";
const privateKey = process.env.DEPLOYER_PRIVATE_KEY?.trim();
if (!privateKey || !/^(0x)?[0-9a-fA-F]{64}$/.test(privateKey)) {
  throw new Error("Set DEPLOYER_PRIVATE_KEY in .env to the private key of a funded Sepolia wallet.");
}

const artifactPath = resolve(root, ".hardhat/artifacts/contracts/MedChain.sol/MedChain.json");
const artifact = JSON.parse(await readFile(artifactPath, "utf8"));

const provider = new ethers.JsonRpcProvider(rpcUrl);
const network = await provider.getNetwork();
if (network.chainId !== 11155111n) throw new Error(`SEPOLIA_RPC_URL points at chain ${network.chainId}, not Sepolia.`);
const wallet = new ethers.Wallet(privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`, provider);
const balance = await provider.getBalance(wallet.address);
if (balance === 0n) throw new Error(`Deployer ${wallet.address} has no Sepolia ETH.`);

const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, wallet);
const contract = await factory.deploy();
await contract.waitForDeployment();
const address = await contract.getAddress();

const envPath = resolve(root, ".env");
let envText = "";
try {
  envText = await readFile(envPath, "utf8");
} catch {
  envText = "";
}
if (/^VITE_CONTRACT_ADDRESS=/m.test(envText)) {
  envText = envText.replace(/^VITE_CONTRACT_ADDRESS=.*$/m, `VITE_CONTRACT_ADDRESS=${address}`);
} else {
  envText += `${envText.endsWith("\n") || !envText ? "" : "\n"}VITE_CONTRACT_ADDRESS=${address}\n`;
}
await writeFile(envPath, envText);

console.log(`Deployed MedChain to ${address}`);
console.log(`Platform owner (approves hospitals): ${wallet.address}`);
console.log("Updated VITE_CONTRACT_ADDRESS in .env. Restart the API server and Vite.");
