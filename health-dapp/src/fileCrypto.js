const FILE_MAGIC = new TextEncoder().encode("MCDF");
const FILE_VERSION = 2;
const BACKUP_VERSION = 1;
const PBKDF2_ITERATIONS = 600_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const FILE_KEY_CONTEXT = encoder.encode("MedChain file key v2");

function toBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function fromBase64(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function makeDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function deriveBackupKey(password, salt) {
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptFile(file, password) {
  if (typeof password !== "string" || password.length < 12) {
    throw new Error("Choose a password with at least 12 characters.");
  }
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const keySalt = crypto.getRandomValues(new Uint8Array(16));
  const keyIv = crypto.getRandomValues(new Uint8Array(12));
  const wrappingKey = await deriveBackupKey(password, keySalt);
  const wrappedKey = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: keyIv, additionalData: FILE_KEY_CONTEXT },
    wrappingKey,
    await crypto.subtle.exportKey("raw", key),
  ));
  const header = encoder.encode(JSON.stringify({
    version: FILE_VERSION,
    iv: toBase64(iv),
    keySalt: toBase64(keySalt),
    keyIv: toBase64(keyIv),
    wrappedKey: toBase64(wrappedKey),
  }));
  const metadata = encoder.encode(JSON.stringify({
    contentType: file.type || "application/octet-stream",
    fileName: file.name || "encrypted-file",
  }));
  const fileBytes = new Uint8Array(await file.arrayBuffer());
  const plaintext = new Uint8Array(4 + metadata.length + fileBytes.length);
  new DataView(plaintext.buffer).setUint32(0, metadata.length);
  plaintext.set(metadata, 4);
  plaintext.set(fileBytes, 4 + metadata.length);
  const encrypted = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: header },
    key,
    plaintext,
  ));
  const prefix = new Uint8Array(FILE_MAGIC.length + 4 + header.length);
  prefix.set(FILE_MAGIC);
  new DataView(prefix.buffer).setUint32(FILE_MAGIC.length, header.length);
  prefix.set(header, FILE_MAGIC.length + 4);

  return {
    blob: new Blob([prefix, encrypted], { type: "application/octet-stream" }),
    fileName: file.name || "encrypted-file",
    contentType: file.type || "application/octet-stream",
    createdAt: new Date().toISOString(),
  };
}

function parseFileEnvelope(bytes) {
  const headerStart = FILE_MAGIC.length + 4;
  if (bytes.length <= headerStart || !FILE_MAGIC.every((byte, index) => bytes[index] === byte)) {
    throw new Error("This IPFS file is not a supported encrypted MedChain file.");
  }
  const headerLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    .getUint32(FILE_MAGIC.length);
  const payloadStart = headerStart + headerLength;
  if (headerLength === 0 || payloadStart >= bytes.length) {
    throw new Error("The encrypted file envelope is incomplete.");
  }
  let header;
  try {
    header = JSON.parse(decoder.decode(bytes.subarray(headerStart, payloadStart)));
  } catch {
    throw new Error("The encrypted file metadata is invalid.");
  }
  if (![1, FILE_VERSION].includes(header.version) || typeof header.iv !== "string") {
    throw new Error("This encrypted file version is not supported.");
  }
  return { header, headerBytes: bytes.subarray(headerStart, payloadStart), payload: bytes.subarray(payloadStart) };
}

export async function unlockFileKey(blob, password) {
  if (typeof password !== "string" || password.length < 12) {
    throw new Error("Record passwords must be at least 12 characters.");
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const { header } = parseFileEnvelope(bytes);
  if (
    header.version !== FILE_VERSION
    || typeof header.keySalt !== "string"
    || typeof header.keyIv !== "string"
    || typeof header.wrappedKey !== "string"
  ) {
    throw new Error("This file does not contain a password-protected key.");
  }
  let rawKey;
  try {
    const wrappingKey = await deriveBackupKey(password, fromBase64(header.keySalt));
    rawKey = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(header.keyIv), additionalData: FILE_KEY_CONTEXT },
      wrappingKey,
      fromBase64(header.wrappedKey),
    );
  } catch {
    throw new Error("Could not unlock this record. Check the password and try again.");
  }
  return toBase64(new Uint8Array(rawKey));
}

export async function decryptFileWithPassword(blob, password) {
  return decryptFile(blob, await unlockFileKey(blob, password));
}

export async function decryptFile(blob, keyBase64) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const { header, headerBytes, payload } = parseFileEnvelope(bytes);
  const key = await crypto.subtle.importKey("raw", fromBase64(keyBase64), "AES-GCM", false, ["decrypt"]);
  let plaintext;
  try {
    plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(header.iv), additionalData: headerBytes },
      key,
      payload,
    );
  } catch {
    throw new Error("Could not decrypt the file. Check the file key or record password.");
  }
  const decryptedBytes = new Uint8Array(plaintext);
  if (decryptedBytes.length < 5) throw new Error("The decrypted file contents are incomplete.");
  const metadataLength = new DataView(decryptedBytes.buffer, decryptedBytes.byteOffset, decryptedBytes.byteLength)
    .getUint32(0);
  const fileStart = 4 + metadataLength;
  if (metadataLength === 0 || fileStart > decryptedBytes.length) {
    throw new Error("The decrypted file metadata is invalid.");
  }
  let metadata;
  try {
    metadata = JSON.parse(decoder.decode(decryptedBytes.subarray(4, fileStart)));
  } catch {
    throw new Error("The decrypted file metadata is invalid.");
  }
  if (typeof metadata.fileName !== "string" || typeof metadata.contentType !== "string") {
    throw new Error("The decrypted file metadata is incomplete.");
  }
  return {
    blob: new Blob([decryptedBytes.subarray(fileStart)], { type: metadata.contentType }),
    fileName: metadata.fileName,
  };
}

export async function createShareKeyPair() {
  const keyPair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", keyPair.publicKey));
  const privateKeyBytes = await crypto.subtle.exportKey("pkcs8", keyPair.privateKey);
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    privateKeyBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    ["deriveBits"],
  );
  return { privateKey, publicKey: toBase64(publicKey) };
}

export async function deriveShareKey(privateKey, remotePublicKey, sessionId) {
  const publicKey = await crypto.subtle.importKey(
    "raw",
    fromBase64(remotePublicKey),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const sharedSecret = await crypto.subtle.deriveBits({ name: "ECDH", public: publicKey }, privateKey, 256);
  const material = await crypto.subtle.importKey("raw", sharedSecret, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encoder.encode(sessionId),
      info: encoder.encode("MedChain record-key sharing v1"),
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptSharedFileKeys(fileKeys, shareKey, sessionId) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = encoder.encode(JSON.stringify(fileKeys));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(sessionId) },
    shareKey,
    plaintext,
  );
  return {
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  };
}

export async function decryptSharedFileKeys(envelope, shareKey, sessionId) {
  let plaintext;
  try {
    plaintext = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: fromBase64(envelope.iv),
        additionalData: encoder.encode(sessionId),
      },
      shareKey,
      fromBase64(envelope.ciphertext),
    );
  } catch {
    throw new Error("Could not open this consultation bundle. Its session or key is invalid.");
  }
  let fileKeys;
  try {
    fileKeys = JSON.parse(decoder.decode(plaintext));
  } catch {
    throw new Error("The consultation bundle is invalid.");
  }
  if (!Array.isArray(fileKeys) || fileKeys.some((file) => (
    typeof file.cid !== "string"
    || typeof file.key !== "string"
    || (file.condition !== undefined && typeof file.condition !== "string")
  ))) {
    throw new Error("The consultation bundle does not contain valid file keys.");
  }
  return fileKeys;
}

export async function createKeyBackup(files, walletAddress, password) {
  if (password.length < 12) throw new Error("Choose a backup password with at least 12 characters.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveBackupKey(password, salt);
  const plaintext = encoder.encode(JSON.stringify({
    version: BACKUP_VERSION,
    walletAddress,
    createdAt: new Date().toISOString(),
    files,
  }));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
  return JSON.stringify({
    format: "medchain-key-backup",
    version: BACKUP_VERSION,
    kdf: "PBKDF2-SHA256",
    iterations: PBKDF2_ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  }, null, 2);
}

export async function openKeyBackup(backupText, password, expectedWallet) {
  let backup;
  try {
    backup = JSON.parse(backupText);
  } catch {
    throw new Error("The selected file is not a valid MedChain key backup.");
  }
  if (
    backup.format !== "medchain-key-backup"
    || backup.version !== BACKUP_VERSION
    || backup.kdf !== "PBKDF2-SHA256"
    || backup.iterations !== PBKDF2_ITERATIONS
    || typeof backup.salt !== "string"
    || typeof backup.iv !== "string"
    || typeof backup.ciphertext !== "string"
  ) {
    throw new Error("The key backup format or version is not supported.");
  }

  let plaintext;
  try {
    const key = await deriveBackupKey(password, fromBase64(backup.salt));
    plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(backup.iv) },
      key,
      fromBase64(backup.ciphertext),
    );
  } catch {
    throw new Error("Could not open the key backup. Check the password and try again.");
  }

  let payload;
  try {
    payload = JSON.parse(decoder.decode(plaintext));
  } catch {
    throw new Error("The decrypted key backup contents are invalid.");
  }
  if (
    payload.version !== BACKUP_VERSION
    || payload.walletAddress?.toLowerCase() !== expectedWallet.toLowerCase()
    || !Array.isArray(payload.files)
    || payload.files.some((file) => (
      typeof file.cid !== "string"
      || typeof file.key !== "string"
      || typeof file.fileName !== "string"
      || typeof file.contentType !== "string"
    ))
  ) {
    throw new Error("This backup is invalid or belongs to a different wallet.");
  }

  return payload.files;
}

export function downloadKeyBackup(contents, walletAddress) {
  const filename = `medchain-keys-${walletAddress.slice(0, 8)}.mcbackup`;
  makeDownload(new Blob([contents], { type: "application/json" }), filename);
}

export function downloadDecryptedFile(blob, fileName) {
  makeDownload(blob, fileName);
}

export function bytesToBase64(bytes) {
  return toBase64(bytes);
}

export function base64ToBytes(value) {
  return fromBase64(value);
}

const doctorKeyDbName = "medchain-doctor-keys-v1";
const doctorKeyStore = "provider-keypairs";

function openDoctorKeyDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(doctorKeyDbName, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(doctorKeyStore)) {
        request.result.createObjectStore(doctorKeyStore);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open doctor key storage."));
  });
}

async function readDoctorPrivateKey(walletAddress) {
  const db = await openDoctorKeyDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(doctorKeyStore, "readonly");
    const request = transaction.objectStore(doctorKeyStore).get(walletAddress.toLowerCase());
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error("Could not load the doctor key."));
  });
}

async function writeDoctorPrivateKey(walletAddress, keyPair) {
  const db = await openDoctorKeyDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(doctorKeyStore, "readwrite");
    transaction.objectStore(doctorKeyStore).put(keyPair, walletAddress.toLowerCase());
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("Could not save the doctor key."));
  });
}

export async function getOrCreateDoctorIdentity(walletAddress) {
  const existing = await readDoctorPrivateKey(walletAddress);
  if (existing?.privateKey && existing?.publicKey) return existing;
  const keyPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    false,
    ["deriveBits"],
  );
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", keyPair.publicKey));
  const storedPair = { privateKey: keyPair.privateKey, publicKey };
  await writeDoctorPrivateKey(walletAddress, storedPair);
  return storedPair;
}

async function deriveFileWrapKey(privateKey, remotePublicKey, salt, binding) {
  const publicKey = await crypto.subtle.importKey(
    "raw",
    remotePublicKey,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const sharedSecret = await crypto.subtle.deriveBits(
    { name: "ECDH", public: publicKey },
    privateKey,
    256,
  );
  const material = await crypto.subtle.importKey("raw", sharedSecret, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt,
      info: encoder.encode(`MedChain-FileKey-v1|${binding}`),
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function wrapFileKeyForDoctor({ patientAddress, doctorAddress, cid, fileKeyBase64, doctorPublicKey }) {
  const ephemeral = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    false,
    ["deriveBits"],
  );
  const doctorPublic = doctorPublicKey.startsWith("0x")
    ? Uint8Array.from(doctorPublicKey.slice(2).match(/.{2}/g).map((byte) => parseInt(byte, 16)))
    : fromBase64(doctorPublicKey);
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const binding = `${patientAddress.toLowerCase()}|${doctorAddress.toLowerCase()}|${cid}`;
  const sessionKey = await deriveFileWrapKey(ephemeral.privateKey, doctorPublic, salt, binding);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(binding) },
    sessionKey,
    fromBase64(fileKeyBase64),
  ));
  const ephemeralPublic = new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey));
  return { ephemeralPublic, ciphertext, iv, salt };
}

export async function unwrapFileKeyForDoctor({ patientAddress, doctorAddress, cid, doctorPrivateKey, ephemeralPublicKey, encryptedFileKey, iv, salt }) {
  const binding = `${patientAddress.toLowerCase()}|${doctorAddress.toLowerCase()}|${cid}`;
  const sessionKey = await deriveFileWrapKey(doctorPrivateKey, ephemeralPublicKey, salt, binding);
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(binding) },
    sessionKey,
    encryptedFileKey,
  );
  return toBase64(new Uint8Array(plaintext));
}
