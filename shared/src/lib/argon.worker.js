import { argon2id } from "hash-wasm";

self.onmessage = async ({ data }) => {
  try {
    const key = await argon2id(data);
    self.postMessage(key);
    if (key instanceof Uint8Array) key.fill(0);
  } catch {
    self.postMessage(null);
  } finally {
    data.password.fill(0);
  }
};
