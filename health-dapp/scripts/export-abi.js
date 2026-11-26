// Copies the ABI from the Hardhat build into src/contract/MedChain.abi.json.
// The browser app and the API server both import that file, so every client
// always matches the compiled contract.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const artifactPath = resolve(root, ".hardhat/artifacts/contracts/MedChain.sol/MedChain.json");
const outputPath = resolve(root, "src/contract/MedChain.abi.json");

const artifact = JSON.parse(await readFile(artifactPath, "utf8"));
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(artifact.abi, null, 2)}\n`);
console.log(`Wrote ${artifact.abi.length} ABI entries to src/contract/MedChain.abi.json`);
