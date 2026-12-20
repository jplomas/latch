// The vault worker serializes operations. Release Argon2 memory after each file.
export async function derive(options) {
  if (typeof Worker === "undefined") {
    const { argon2id } = await import("hash-wasm");
    return argon2id(options);
  }
  const worker = new Worker(new URL("./argon.worker.js", import.meta.url), {
    type: "module",
  });
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) =>
        data instanceof Uint8Array
          ? resolve(data)
          : reject(Error("Argon2id failed"));
      worker.onerror = worker.onmessageerror = () =>
        reject(Error("Argon2id worker unavailable"));
      worker.postMessage(options);
    });
  } finally {
    worker.terminate();
  }
}
