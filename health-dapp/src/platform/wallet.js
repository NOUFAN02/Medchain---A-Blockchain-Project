import { ethers } from "ethers";
import { CONTRACT_ABI, CONTRACT_ADDRESS, SEPOLIA_CHAIN_ID } from "../config";

export function friendlyWalletError(error) {
  if (error?.code === "ACTION_REJECTED" || error?.code === 4001) return "The request was cancelled in MetaMask.";
  return error?.reason || error?.shortMessage || error?.message || "An unexpected wallet error occurred.";
}

export async function switchToSepolia() {
  if (!window.ethereum) throw new Error("MetaMask was not detected. Install it to continue.");
  const chainId = `0x${SEPOLIA_CHAIN_ID.toString(16)}`;
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (error) {
    if (error.code !== 4902) throw error;
    await window.ethereum.request({
      method: "wallet_addEthereumChain",
      params: [{
        chainId,
        chainName: "Sepolia Test Network",
        nativeCurrency: { name: "Sepolia ETH", symbol: "SEP", decimals: 18 },
        rpcUrls: ["https://ethereum-sepolia-rpc.publicnode.com"],
        blockExplorerUrls: ["https://sepolia.etherscan.io"],
      }],
    });
  }
}

/**
 * Returns the MedChain contract bound to MetaMask. With `expectedAccount`, a
 * signer is returned only if MetaMask's active account is the signed-in wallet,
 * so transactions can never be sent from a different account by accident.
 */
export async function getMedChainContract({ withSigner = false, expectedAccount } = {}) {
  if (!window.ethereum) throw new Error("MetaMask was not detected. Install it to continue.");
  if (!CONTRACT_ADDRESS || !ethers.isAddress(CONTRACT_ADDRESS)) {
    throw new Error("The MedChain contract address is not configured. Set VITE_CONTRACT_ADDRESS and restart Vite.");
  }
  const provider = new ethers.BrowserProvider(window.ethereum);
  const network = await provider.getNetwork();
  if (Number(network.chainId) !== SEPOLIA_CHAIN_ID) {
    throw new Error("Switch MetaMask to the Sepolia network to continue.");
  }
  if (!withSigner) return new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, provider);
  const signer = await provider.getSigner();
  const signerAddress = (await signer.getAddress()).toLowerCase();
  if (expectedAccount && signerAddress !== expectedAccount.toLowerCase()) {
    throw new Error(`MetaMask is using ${signerAddress}. Switch to the signed-in wallet ${expectedAccount.toLowerCase()}.`);
  }
  return new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
}
