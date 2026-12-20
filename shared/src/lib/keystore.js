// go-qrl encryptedKeyJSONV1. Keep identical to Latch's portable file codec.
// KDF scheduling belongs to the host. Never forward unvalidated file options.
import {
  isValidChecksumAddress,
  newWalletFromExtendedSeed,
} from "@theqrl/wallet.js";
import { bytes, hex, open, openLegacy, strongPassword } from "./encryption.js";

function exact(value, fields) {
  return (
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((field) => Object.hasOwn(value, field))
  );
}

function validAddress(value) {
  return (
    typeof value === "string" &&
    /^Q[0-9a-fA-F]{128}$/.test(value) &&
    (!/[a-f]/.test(value) ||
      !/[A-F]/.test(value) ||
      isValidChecksumAddress(value))
  );
}

function addressOf(seed, expected) {
  if (!/^010000[0-9a-f]{96}$/i.test(seed))
    throw Error("Invalid QRL v2.0 extended seed");
  const address = newWalletFromExtendedSeed(seed)
    .getAddressStr()
    .toLowerCase()
    .replace(/^q/, "Q");
  if (
    expected !== undefined &&
    (!validAddress(expected) ||
      expected.toLowerCase() !== address.toLowerCase())
  )
    throw Error("Wallet address does not match the encrypted seed");
  return address;
}

export function validateKeystore(file) {
  const c = file?.crypto,
    k = c?.kdfparams;
  if (
    !exact(file, ["address", "crypto", "id", "version"]) ||
    file.version !== 1 ||
    typeof file.id !== "string" ||
    !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(file.id) ||
    !validAddress(file.address) ||
    !exact(c, ["cipher", "cipherparams", "ciphertext", "kdf", "kdfparams"]) ||
    c.cipher !== "aes-256-gcm" ||
    c.kdf !== "argon2id" ||
    !exact(c.cipherparams, ["iv"]) ||
    !exact(k, ["salt", "m", "p", "t", "dklen"]) ||
    ![262144, 4096].includes(k.m) ||
    k.t !== 8 ||
    k.p !== 1 ||
    k.dklen !== 32
  )
    throw Error("Unsupported go-qrl v1 keystore or Argon2id cost");
  bytes(k.salt, 32);
  bytes(c.cipherparams.iv, 12);
  bytes(c.ciphertext, 67);
  return file;
}

async function passwordKey(password, params, derive, usage) {
  if (typeof password !== "string" || !password || password.length > 1024)
    throw Error("Enter a file passphrase");
  const input = new TextEncoder().encode(password);
  let key;
  try {
    key = await derive({
      password: input,
      salt: bytes(params.salt, 32),
      memorySize: params.m,
      iterations: 8,
      parallelism: 1,
      hashLength: 32,
      outputType: "binary",
    });
    return await crypto.subtle.importKey("raw", key, "AES-GCM", false, [usage]);
  } catch {
    throw Error(
      "Argon2id unavailable. Check WebAssembly support and available memory (256 MiB plus overhead).",
    );
  } finally {
    input.fill(0);
    key?.fill(0);
  }
}

export async function exportKeystore(seed, password, derive) {
  strongPassword(password);
  const raw = seed.replace(/^0x/i, "");
  const address = addressOf(raw);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const params = {
    dklen: 32,
    m: 262144,
    p: 1,
    salt: hex(crypto.getRandomValues(new Uint8Array(32))),
    t: 8,
  };
  const key = await passwordKey(password, params, derive, "encrypt");
  const plain = bytes(raw, 51);
  try {
    const result = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      plain,
    );
    return {
      version: 1,
      id: crypto.randomUUID(),
      address,
      crypto: {
        cipher: "aes-256-gcm",
        cipherparams: { iv: hex(iv) },
        ciphertext: hex(new Uint8Array(result)),
        kdf: "argon2id",
        kdfparams: params,
      },
    };
  } finally {
    plain.fill(0);
  }
}

export async function importWallet(file, password, derive) {
  if (file?.type === "qrl-encrypted-wallet") {
    if (file.version !== 1 || file.wallet?.format !== "qrl-latch-encrypted")
      throw Error("Invalid Latch wallet wrapper");
    file = file.wallet;
  }
  if (file?.format === "qrl-latch-encrypted") {
    if (
      file.version !== 1 ||
      file.purpose !== "wallet" ||
      file.cipher !== "AES-256-GCM" ||
      typeof file.ciphertext !== "string" ||
      file.ciphertext.length > 4096
    )
      throw Error("Invalid Latch wallet envelope");
    bytes(file.iv, 12);
    bytes(file.ciphertext);
    const payload = await open(file, password, "wallet");
    if (typeof payload?.hexSeed !== "string")
      throw Error("Invalid wallet contents");
    const seed = payload.hexSeed.replace(/^0x/i, "");
    addressOf(seed, payload.address);
    return seed;
  }
  if (file?.version === 3) {
    const seed = await openLegacy(file, password);
    addressOf(seed);
    return seed;
  }
  const { address, crypto: c } = validateKeystore(file);
  const key = await passwordKey(password, c.kdfparams, derive, "decrypt");
  let plain;
  try {
    plain = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: bytes(c.cipherparams.iv, 12) },
        key,
        bytes(c.ciphertext, 67),
      ),
    );
  } catch {
    throw Error("Incorrect passphrase or damaged keystore");
  }
  try {
    const seed = hex(plain);
    addressOf(seed, address);
    return seed;
  } finally {
    plain.fill(0);
  }
}
