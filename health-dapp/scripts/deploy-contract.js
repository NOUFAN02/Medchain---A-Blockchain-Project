import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ethers } from "ethers";

const rpcUrl = process.env.SEPOLIA_RPC_URL?.trim() || "https://ethereum-sepolia-rpc.publicnode.com";
const privateKey = process.env.DEPLOYER_PRIVATE_KEY?.trim();
if (!privateKey || privateKey.startsWith("your-") || privateKey === "******") {
  throw new Error("Set DEPLOYER_PRIVATE_KEY in .env to the private key of a funded Sepolia wallet.");
}

const binPath = resolve(process.cwd(), "contracts_MedChain_sol_MedChain.bin");
const bytecode = (await readFile(binPath, "utf8")).trim();
if (!/^0x?[0-9a-fA-F]+$/.test(bytecode)) {
  throw new Error("Compiled bytecode is missing or invalid. Compile contracts/MedChain.sol first.");
}

const provider = new ethers.JsonRpcProvider(rpcUrl);
const wallet = new ethers.Wallet(privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`, provider);
const balance = await provider.getBalance(wallet.address);
if (balance === 0n) throw new Error(`Deployer ${wallet.address} has no Sepolia ETH.`);

const factory = new ethers.ContractFactory([], `0x${bytecode.replace(/^0x/, "")}`, wallet);
const contract = await factory.deploy();
await contract.waitForDeployment();
const address = await contract.getAddress();

const envPath = resolve(process.cwd(), ".env");
let envText = await readFile(envPath, "utf8");
if (/^VITE_CONTRACT_ADDRESS=/m.test(envText)) {
  envText = envText.replace(/^VITE_CONTRACT_ADDRESS=.*$/m, `VITE_CONTRACT_ADDRESS=${address}`);
} else {
  envText += `\nVITE_CONTRACT_ADDRESS=${address}\n`;
}
await writeFile(envPath, envText);

console.log(`Deployed MedChain to ${address}`);
console.log("Updated VITE_CONTRACT_ADDRESS in .env");
console.log("Restart npm run dev so Vite reloads the frontend configuration.");
