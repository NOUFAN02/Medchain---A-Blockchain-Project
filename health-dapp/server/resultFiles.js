import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";

const IV_LENGTH = 12;
const TAG_LENGTH = 16;

/**
 * Loads the 256-bit key used to encrypt lab result files at rest. It comes from
 * RESULT_ENCRYPTION_KEY (64 hex chars) or, failing that, a key file that is
 * created on first run next to the data store.
 */
export async function loadResultKey({ envValue, keyFilePath }) {
  if (envValue) {
    if (!/^[0-9a-fA-F]{64}$/.test(envValue.trim())) throw new Error("RESULT_ENCRYPTION_KEY must be 64 hexadecimal characters.");
    return Buffer.from(envValue.trim(), "hex");
  }
  if (existsSync(keyFilePath)) {
    const stored = (await readFile(keyFilePath, "utf8")).trim();
    if (!/^[0-9a-fA-F]{64}$/.test(stored)) throw new Error(`${keyFilePath} does not contain a valid 256-bit hex key.`);
    return Buffer.from(stored, "hex");
  }
  const key = randomBytes(32);
  await writeFile(keyFilePath, key.toString("hex"), { mode: 0o600 });
  console.warn(`Created a new result-file encryption key at ${keyFilePath}. Back it up; result files cannot be read without it.`);
  return key;
}

export function createResultFileStore({ directory, key }) {
  const root = resolve(directory);

  function pathFor(storageName) {
    if (!/^[\w.-]+$/.test(storageName)) throw new Error("Invalid storage name.");
    const filePath = join(root, storageName);
    if (!filePath.startsWith(`${root}${sep}`)) throw new Error("Invalid storage name.");
    return filePath;
  }

  function encrypt(storageName, plaintext) {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(storageName));
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
  }

  function decrypt(storageName, stored) {
    const iv = stored.subarray(0, IV_LENGTH);
    const tag = stored.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(storageName));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(stored.subarray(IV_LENGTH + TAG_LENGTH)), decipher.final()]);
  }

  return {
    async write(storageName, plaintext) {
      await mkdir(root, { recursive: true });
      await writeFile(pathFor(storageName), encrypt(storageName, plaintext));
    },
    async read(storageName) {
      return decrypt(storageName, await readFile(pathFor(storageName)));
    },
    async remove(storageName) {
      await rm(pathFor(storageName), { force: true });
    },
    /** Encrypts result files written in plaintext by the previous version. */
    async migratePlaintext(orders) {
      let migrated = 0;
      for (const order of orders) {
        const file = order.resultFile;
        if (!file?.storageName || file.encrypted) continue;
        const filePath = pathFor(file.storageName);
        if (!existsSync(filePath)) continue;
        await writeFile(filePath, encrypt(file.storageName, await readFile(filePath)));
        file.encrypted = true;
        delete file.url;
        migrated += 1;
      }
      return migrated;
    },
  };
}
