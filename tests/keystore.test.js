import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { toChecksumAddress } from "@theqrl/wallet.js";
import { argon2id } from "hash-wasm";
import {
  exportKeystore,
  importWallet,
} from "../shared/src/lib/keystore.js";
import { seal } from "../shared/src/lib/encryption.js";

// Public QRL conformance account. Never fund it.
const seed =
  "010000f29f58aff0b00de2844f7e20bd9eeaacc379150043beeb328335817512b29fbb7184da84a092f842b2a06d72a24a5d28";
const pass = "QRL public fixture 2026";
const fixture = (suffix = "") =>
  JSON.parse(
    readFileSync(
      new URL("./fixtures/keystore-v1" + suffix + ".json", import.meta.url),
      "utf8",
    ),
  );
test("native standard and light go-qrl files recover all 51 bytes", async () => {
  for (const file of [fixture(), fixture("-light")])
    assert.equal(await importWallet(file, pass, argon2id), seed);
});
test("native and Latch imports require a checksum for uppercase hex", async () => {
  const file = fixture("-light");
  const checksum = toChecksumAddress(file.address);
  const uppercase = file.address.toUpperCase();
  assert.notEqual(uppercase, checksum);
  for (const address of [checksum, uppercase]) {
    const envelope = await seal({ hexSeed: seed, address }, pass, "wallet");
    for (const input of [{ ...file, address }, envelope]) {
      const result = importWallet(input, pass, argon2id);
      if (address === checksum) assert.equal(await result, seed);
      else await assert.rejects(result, /keystore|address/);
    }
  }
});
test("reject malformed files before allocating Argon2 memory", async () => {
  let calls = 0;
  for (const edit of [
    (f) => (f.version = 2),
    (f) => (f.id = ""),
    (f) => (f.crypto.kdfparams.m = 2 ** 30),
    (f) => (f.crypto.kdfparams.p = 2),
    (f) => (f.crypto.kdfparams.t = "8"),
    (f) => (f.crypto.cipherparams.iv = "00"),
    (f) => (f.crypto.ciphertext += "00"),
    (f) => (f.crypto.kdf = "scrypt"),
    (f) => (f.crypto.kdfparams.salt = "ff"),
    (f) => (f.type = "qrl-latch-vault-backup"),
  ]) {
    const f = fixture();
    edit(f);
    await assert.rejects(
      importWallet(f, pass, () => {
        calls++;
      }),
    );
  }
  assert.equal(calls, 0);
});
test("authenticate passphrase and tag and verify address independently", async () => {
  const file = fixture("-light");
  await assert.rejects(importWallet(file, pass + " ", argon2id), /passphrase/);
  file.address = "Q" + "0".repeat(128);
  await assert.rejects(importWallet(file, pass, argon2id), /address/);
  file.crypto.ciphertext =
    file.crypto.ciphertext.slice(0, -1) +
    (file.crypto.ciphertext.endsWith("0") ? "1" : "0");
  await assert.rejects(importWallet(file, pass, argon2id), /damaged/);
});
test("new files use fresh standard parameters and exact UTF-8", async () => {
  const pw = pass + " e\u0301 ";
  const a = await exportKeystore(seed, pw, argon2id),
    b = await exportKeystore(seed, pw, argon2id);
  assert.equal(a.address, fixture().address);
  assert.equal(a.crypto.kdfparams.m, 262144);
  for (const field of [
    (f) => f.id,
    (f) => f.crypto.cipherparams.iv,
    (f) => f.crypto.kdfparams.salt,
    (f) => f.crypto.ciphertext,
  ])
    assert.notEqual(field(a), field(b));
  assert.equal(await importWallet(a, pw, argon2id), seed);
  await assert.rejects(importWallet(a, pw.normalize("NFC"), argon2id));
  await assert.rejects(
    exportKeystore("02" + seed.slice(2), pass, argon2id),
    /seed/,
  );
});
test("bare and wrapped Latch files verify the optional inner address", async () => {
  const wallet = await seal(
    { hexSeed: "0x" + seed, address: fixture().address },
    pass,
    "wallet",
  );
  for (const file of [
    wallet,
    { type: "qrl-encrypted-wallet", version: 1, wallet },
  ])
    assert.equal(await importWallet(file, pass, argon2id), seed);
  await assert.rejects(
    importWallet(
      await seal(
        { hexSeed: seed, address: "Q" + "1".repeat(128) },
        pass,
        "wallet",
      ),
      pass,
      argon2id,
    ),
    /address/,
  );
  await assert.rejects(
    importWallet({ ...wallet, purpose: "vault" }, pass, argon2id),
  );
});

test("shared Latch migration vectors enforce the encrypted address", async () => {
  const cases = JSON.parse(
    readFileSync(new URL("./fixtures/latch-wallets.json", import.meta.url)),
  );
  for (const wrap of [
    (wallet) => wallet,
    (wallet) => ({ type: "qrl-encrypted-wallet", version: 1, wallet }),
  ]) {
    const password = "Gateway test passphrase";
    assert.equal(
      await importWallet(wrap(cases.correct), password, argon2id),
      "010000" + "aa".repeat(48),
    );
    await assert.rejects(
      importWallet(wrap(cases.wrong), password, argon2id),
      /address/,
    );
  }
});
