import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createKeyBackup,
  createShareKeyPair,
  decryptFile,
  decryptFileWithPassword,
  decryptSharedFileKeys,
  deriveShareKey,
  encryptFile,
  encryptSharedFileKeys,
  openKeyBackup,
  unlockFileKey,
} from "./fileCrypto.js";

const wallet = "0x1234567890abcdef1234567890abcdef12345678";

test("encrypts a file with a password-wrapped key and rejects a wrong password", async () => {
  const original = new Blob(["synthetic test record"], { type: "application/json" });
  original.name = "sample.json";
  const password = "correct-horse-battery";
  const encrypted = await encryptFile(original, password);

  assert.equal(encrypted.blob.type, "application/octet-stream");
  assert.equal(
    new TextDecoder().decode(await encrypted.blob.arrayBuffer()).includes("sample.json"),
    false,
  );
  assert.notDeepEqual(
    new Uint8Array(await encrypted.blob.arrayBuffer()),
    new Uint8Array(await original.arrayBuffer()),
  );

  const fileKey = await unlockFileKey(encrypted.blob, password);
  const decrypted = await decryptFile(encrypted.blob, fileKey);
  assert.equal(decrypted.fileName, "sample.json");
  assert.equal(await decrypted.blob.text(), "synthetic test record");
  assert.equal(await (await decryptFileWithPassword(encrypted.blob, password)).blob.text(), "synthetic test record");
  await assert.rejects(() => unlockFileKey(encrypted.blob, "wrong-password-123"), /Check the password/);

  const tamperedBytes = new Uint8Array(await encrypted.blob.arrayBuffer());
  const headerLength = new DataView(tamperedBytes.buffer).getUint32(4);
  const headerStart = 8;
  const headerEnd = headerStart + headerLength;
  const header = new TextDecoder().decode(tamperedBytes.slice(headerStart, headerEnd));
  const tamperedHeaderText = header.replace(/("iv":")([^"])/, (_, prefix, character) => `${prefix}${character === "A" ? "B" : "A"}`);
  const tamperedHeader = new TextEncoder().encode(tamperedHeaderText);
  assert.equal(tamperedHeader.length, headerLength);
  tamperedBytes.set(tamperedHeader, headerStart);
  await assert.rejects(
    () => decryptFile(new Blob([tamperedBytes]), fileKey),
    /Could not decrypt/,
  );
});

test("protects keys in a wallet-bound backup and rejects a wrong password", async () => {
  const original = new Blob(["synthetic test record"], { type: "application/json" });
  original.name = "sample.json";
  const encrypted = await encryptFile(original, "correct-horse-battery");
  const fileKey = await unlockFileKey(encrypted.blob, "correct-horse-battery");
  const entries = [{
    cid: "bafybeigdyrzt",
    key: fileKey,
    fileName: encrypted.fileName,
    contentType: encrypted.contentType,
    createdAt: encrypted.createdAt,
  }];
  const backup = await createKeyBackup(entries, wallet, "correct-horse-battery");

  assert.equal(backup.includes(encrypted.key), false);
  assert.deepEqual(await openKeyBackup(backup, "correct-horse-battery", wallet), entries);
  await assert.rejects(() => openKeyBackup(backup, "wrong-password-123", wallet), /Check the password/);
  await assert.rejects(() => openKeyBackup(backup, "correct-horse-battery", `${wallet}0`), /different wallet/);
});

test("derives a matching session key and encrypts only the approved file-key bundle", async () => {
  const patient = await createShareKeyPair();
  const doctor = await createShareKeyPair();
  const sessionId = "a".repeat(64);
  const patientKey = await deriveShareKey(patient.privateKey, doctor.publicKey, sessionId);
  const doctorKey = await deriveShareKey(doctor.privateKey, patient.publicKey, sessionId);
  const approvedFiles = [{
    cid: "bafybeigdyrzt",
    key: "synthetic-file-key",
    fileName: "sample.json",
    contentType: "application/json",
    condition: "synthetic",
  }];
  const envelope = await encryptSharedFileKeys(approvedFiles, patientKey, sessionId);

  assert.equal(patient.privateKey.extractable, false);
  assert.deepEqual(await decryptSharedFileKeys(envelope, doctorKey, sessionId), approvedFiles);
  await assert.rejects(
    () => decryptSharedFileKeys(envelope, doctorKey, `${sessionId.slice(0, -1)}b`),
    /session or key is invalid/,
  );
});
