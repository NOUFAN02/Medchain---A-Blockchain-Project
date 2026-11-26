import { PINATA_GATEWAY } from "../config";

// Dedicated Pinata gateways only serve content pinned to their own account, so a
// gateway/JWT mismatch returns 403. Files are encrypted envelopes, so falling
// back to public gateways exposes nothing readable.
const FALLBACK_GATEWAYS = ["gateway.pinata.cloud", "ipfs.io", "dweb.link"];

/** Downloads an encrypted MedChain envelope by CID, trying each gateway in turn. */
export async function fetchFromIpfs(cid) {
  const gateways = [...new Set([PINATA_GATEWAY, ...FALLBACK_GATEWAYS].filter(Boolean))];
  const failures = [];
  for (const gateway of gateways) {
    try {
      const response = await fetch(`https://${gateway}/ipfs/${encodeURIComponent(cid)}`, { signal: AbortSignal.timeout(30_000) });
      if (response.ok) return await response.blob();
      failures.push(`${gateway} (${response.status})`);
    } catch {
      failures.push(`${gateway} (unreachable)`);
    }
  }
  throw new Error(`Could not download the encrypted file from IPFS: ${failures.join(", ")}.`);
}
