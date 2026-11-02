// Utility functions for MedChain HIS

export const POPULAR_SPECIALTIES = [
  "General Medicine",
  "Cardiology",
  "Neurology",
  "Pediatrics",
  "Orthopedics",
  "Oncology",
  "Radiology",
  "Dermatology",
  "Psychiatry",
  "Emergency Medicine",
  "General Surgery",
  "Anesthesiology",
  "Pathology",
  "Gastroenterology"
];

export function shortenAddress(address, start = 6, end = 4) {
  if (!address) return "";
  if (address.length <= start + end) return address;
  return `${address.slice(0, start)}...${address.slice(-end)}`;
}

export function isValidEthereumAddress(address) {
  if (!address || typeof address !== "string") return false;
  return /^0x[a-fA-F0-9]{40}$/.test(address.trim());
}

export function getExplorerUrl(hashOrAddress, type = "address") {
  const base = "https://sepolia.etherscan.io";
  return `${base}/${type}/${hashOrAddress}`;
}

export function getInitials(name = "") {
  const clean = name.replace(/^(Dr\.?|Doctor|Prof\.?)\s+/i, "").trim();
  if (!clean) return "DR";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function getSpecialtyColor(specialty = "") {
  const spec = specialty.toLowerCase();
  if (spec.includes("cardio")) return { bg: "#fee2e2", text: "#991b1b", border: "#fca5a5" };
  if (spec.includes("neuro")) return { bg: "#f3e8ff", text: "#6b21a8", border: "#d8b4fe" };
  if (spec.includes("pedia")) return { bg: "#fef3c7", text: "#92400e", border: "#fde68a" };
  if (spec.includes("ortho")) return { bg: "#e0e7ff", text: "#3730a3", border: "#c7d2fe" };
  if (spec.includes("oncol")) return { bg: "#fce7f3", text: "#9d174d", border: "#fbcfe8" };
  if (spec.includes("radio")) return { bg: "#e0f2fe", text: "#075985", border: "#bae6fd" };
  if (spec.includes("emerg")) return { bg: "#fee2e2", text: "#b91c1c", border: "#f87171" };
  if (spec.includes("surg")) return { bg: "#ecfdf5", text: "#065f46", border: "#a7f3d0" };
  if (spec.includes("derm")) return { bg: "#ffedd5", text: "#9a3412", border: "#fed7aa" };
  return { bg: "#f0fdfa", text: "#115e59", border: "#99f6e4" };
}

// Local storage helpers for patient connection requests
export function getStoredConnections(adminWallet) {
  if (!adminWallet) return [];
  try {
    const key = `medchain_his_connections_${adminWallet.toLowerCase()}`;
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error("Failed to load connection history", e);
    return [];
  }
}

export function saveStoredConnection(adminWallet, item) {
  if (!adminWallet || !item || !item.address) return;
  try {
    const key = `medchain_his_connections_${adminWallet.toLowerCase()}`;
    const existing = getStoredConnections(adminWallet);
    const normalized = item.address.toLowerCase();
    const filtered = existing.filter((c) => c.address.toLowerCase() !== normalized);
    const updated = [item, ...filtered];
    localStorage.setItem(key, JSON.stringify(updated));
  } catch (e) {
    console.error("Failed to save connection history", e);
  }
}

