import { existsSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";

const COLLECTIONS = ["staffAccounts", "patients", "appointments", "orders", "patientCopies"];

function emptyData() {
  return { version: 2, staffAccounts: {}, patients: {}, appointments: {}, orders: {}, patientCopies: {}, audit: [] };
}

/** Upgrades a version-1 store (from the separate HIS/DApp apps) in place. */
function migrate(data) {
  const next = { ...emptyData(), ...data, version: 2 };
  for (const name of COLLECTIONS) {
    if (!next[name] || typeof next[name] !== "object" || Array.isArray(next[name])) next[name] = {};
  }
  if (!Array.isArray(next.audit)) next.audit = [];
  // Version 1 doctor accounts used passwords; doctors now sign in with their wallet.
  delete next.doctorAccounts;

  for (const [key, patient] of Object.entries(next.patients)) {
    if (!patient.id) patient.id = key;
    delete patient.approved;
    delete patient.connectionExpiresAt;
    delete patient.connectionExpired;
    if (patient.hospitalAddress) patient.hospitalAddress = patient.hospitalAddress.toLowerCase();
    if (patient.wallet) patient.wallet = patient.wallet.toLowerCase();
  }
  const patients = Object.values(next.patients);
  for (const order of Object.values(next.orders)) {
    if (!order.hospitalAddress) {
      const patient = patients.find((item) => item.wallet === order.patientAddress?.toLowerCase());
      if (patient) {
        order.hospitalAddress = patient.hospitalAddress;
        order.patientId = patient.id;
      }
    }
  }
  for (const copy of Object.values(next.patientCopies)) {
    if (!copy.hospitalAddress && copy.sourceId) copy.hospitalAddress = next.orders[copy.sourceId]?.hospitalAddress;
  }
  return next;
}

/**
 * JSON-file store. Writes are serialized and atomic (temp file + rename), and
 * a store that fails to parse is moved aside instead of being silently reset.
 */
export async function openStore(path) {
  let data = emptyData();
  if (existsSync(path)) {
    const text = await readFile(path, "utf8");
    try {
      data = migrate(JSON.parse(text));
    } catch (error) {
      const backup = `${path}.corrupt-${Date.now()}`;
      await rename(path, backup);
      console.error(`HMS store at ${path} could not be parsed (${error.message}). It was moved to ${backup}; starting with an empty store.`);
      data = emptyData();
    }
  }

  let queue = Promise.resolve();
  function save() {
    const snapshot = JSON.stringify(data, null, 2);
    queue = queue.then(async () => {
      const temp = `${path}.tmp`;
      await writeFile(temp, snapshot);
      try {
        await rename(temp, path);
      } catch (error) {
        // Windows can refuse to replace a file another process holds open.
        if (error.code !== "EPERM" && error.code !== "EBUSY") throw error;
        await writeFile(path, snapshot);
      }
    }).catch((error) => {
      console.error("HMS store write failed:", error);
    });
    return queue;
  }

  return { data, save, flush: () => queue };
}

export function createMemoryStore(initial = {}) {
  const data = migrate(initial);
  return { data, save: async () => {}, flush: async () => {} };
}
