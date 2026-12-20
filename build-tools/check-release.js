// Execute the built worker's install handler against its actual release files.
// This catches manifest additions by the bundler that unit fixtures cannot predict.
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { indexedDB } from "fake-indexeddb";
const root = new URL("../apps/pwa/dist/", import.meta.url);
const handlers = {},
  stores = new Map();
let count = 0;
const self = {
  location: { origin: "https://latch.example" },
  addEventListener(type, fn) {
    (handlers[type] ??= []).push(fn);
  },
};
vm.runInNewContext(await readFile(new URL("sw.js", root), "utf8"), {
  self,
  indexedDB,
  URL,
  Request,
  Response,
  AbortController,
  setTimeout,
  clearTimeout,
  caches: {
    keys: async () => [...stores.keys()],
    open: async (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const entries = stores.get(name);
      return {
        put: async (k, v) => entries.set(String(k), v),
        match: async (k) => entries.get(String(k))?.clone(),
      };
    },
    delete: async (name) => stores.delete(name),
  },
  fetch: async (request) => {
    const path = new URL(request.url).pathname.slice(1);
    const bytes = await readFile(new URL(path, root));
    const digest =
      "sha256-" + createHash("sha256").update(bytes).digest("base64");
    if (request.integrity !== digest)
      throw Error(`Missing or incorrect integrity: ${path}`);
    count++;
    return new Response(bytes);
  },
});
const tasks = [];
for (const handler of handlers.install ?? [])
  handler({ waitUntil: (task) => tasks.push(task) });
await Promise.all(tasks);
const shells = [...stores].filter(([name]) => name.startsWith("latch-shell-"));
if (
  !count ||
  stores.size !== 1 ||
  shells.length !== 1 ||
  !shells[0][1].has("/__latch-installed__") ||
  shells[0][1].size !== count + 1
)
  throw Error("Release did not install completely");
console.log(
  `Verified built service worker: ${count} assets with matching SHA-256 digests.`,
);
