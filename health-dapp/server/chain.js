import { Contract, JsonRpcProvider, ZeroAddress, isAddress } from "ethers";

export class ChainUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = "ChainUnavailableError";
    this.status = 503;
  }
}

const lower = (value) => String(value || "").toLowerCase();

/**
 * Builds the role list for a wallet from on-chain state. Order matters: the
 * first entry is the default portal, and "patient" is always available.
 */
export async function resolveWalletRoles(chain, address) {
  const wallet = lower(address);
  const [owner, hospital, pendingHospitalName, doctor] = await Promise.all([
    chain.getOwner(),
    chain.getHospital(wallet),
    chain.getPendingHospitalName(wallet),
    chain.getDoctor(wallet),
  ]);
  const roles = [];
  const profile = {};
  if (owner === wallet) roles.push("owner");
  if (hospital?.isActive) {
    roles.push("hospital");
    profile.hospitalName = hospital.name;
  } else if (pendingHospitalName) {
    roles.push("hospital-pending");
    profile.pendingHospitalName = pendingHospitalName;
  }
  if (doctor) {
    const doctorHospital = await chain.getHospital(doctor.hospitalAdmin);
    if (doctorHospital?.isActive) {
      roles.push("doctor");
      profile.doctorName = doctor.name;
      profile.specialty = doctor.specialty;
      profile.doctorHospitalAddress = doctor.hospitalAdmin;
      profile.doctorHospitalName = doctorHospital.name;
    }
  }
  roles.push("patient");
  return { roles, profile };
}

/** Read-only view of the MedChain contract with a short-lived cache. */
export function createChainReader({ rpcUrl, contractAddress, abi, ttlMs = 10_000, provider: injectedProvider }) {
  if (!contractAddress || !isAddress(contractAddress)) {
    const fail = async () => {
      throw new ChainUnavailableError("VITE_CONTRACT_ADDRESS is not configured on the server. Deploy the contract and restart the API.");
    };
    return { getOwner: fail, getHospital: fail, getPendingHospitalName: fail, getDoctor: fail, getHospitalDoctors: fail, getConnection: fail, invalidate() {} };
  }

  const provider = injectedProvider || new JsonRpcProvider(rpcUrl, 11155111, { staticNetwork: true });
  const contract = new Contract(contractAddress, abi, provider);
  const cache = new Map();

  async function cached(key, load, { fresh = false } = {}) {
    const hit = cache.get(key);
    if (!fresh && hit && hit.expiresAt > Date.now()) return hit.value;
    let value;
    try {
      value = await load();
    } catch (error) {
      // A revert with no data on a view call means the function does not exist at
      // this address: VITE_CONTRACT_ADDRESS points at an older MedChain deployment.
      if (error.code === "CALL_EXCEPTION" && (!error.data || error.data === "0x")) {
        throw new ChainUnavailableError(`The contract at ${contractAddress} is not the current MedChain version. Run \`npm run deploy:sepolia\` and restart the API and Vite.`);
      }
      throw new ChainUnavailableError(`Could not read the MedChain contract: ${error.shortMessage || error.message}`);
    }
    cache.set(key, { value, expiresAt: Date.now() + ttlMs });
    if (cache.size > 5000) cache.delete(cache.keys().next().value);
    return value;
  }

  return {
    getOwner: () => cached("owner", async () => lower(await contract.owner())),
    getHospital: (address) => cached(`hospital:${lower(address)}`, async () => {
      const hospital = await contract.hospitals(address);
      return { name: hospital.name, isActive: hospital.isActive };
    }),
    getPendingHospitalName: (address) => cached(`pending:${lower(address)}`, () => contract.pendingHospitalName(address)),
    getDoctor: (address) => cached(`doctor:${lower(address)}`, async () => {
      const doctor = await contract.doctorProfiles(address);
      if (doctor.wallet === ZeroAddress) return null;
      return { name: doctor.name, specialty: doctor.specialty, wallet: lower(doctor.wallet), hospitalAdmin: lower(doctor.hospitalAdmin) };
    }),
    getHospitalDoctors: (hospital, options) => cached(`doctors:${lower(hospital)}`, async () => {
      const wallets = await contract.getHospitalDoctors(hospital);
      const profiles = await Promise.all(wallets.map((wallet) => contract.doctorProfiles(wallet)));
      return profiles
        .filter((doctor) => doctor.wallet !== ZeroAddress)
        .map((doctor) => ({ name: doctor.name, specialty: doctor.specialty, wallet: lower(doctor.wallet), hospitalAdmin: lower(doctor.hospitalAdmin) }));
    }, options),
    getConnection: (patient, hospital, options) => cached(`connection:${lower(patient)}:${lower(hospital)}`, async () => {
      const connection = await contract.getConnection(patient, hospital);
      return {
        requestedAt: Number(connection.requestedAt),
        expiresAt: Number(connection.expiresAt),
        pending: connection.pending,
        active: connection.active,
      };
    }, options),
    invalidate(address) {
      const needle = lower(address);
      for (const key of cache.keys()) {
        if (!needle || key.includes(needle) || key === "owner") cache.delete(key);
      }
    },
  };
}
