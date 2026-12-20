import {
  transactRecord,
  requireEmpty,
} from "../../shared/src/lib/lifecycle-db.js";
// Replacement code is permitted only for an empty, explicitly approved maintenance update.
// Browser-managed update requests cannot be disabled by a PWA. Keep the device offline.
const manifest = self.__WB_MANIFEST;
const CACHE = "latch-shell-" + __BUILD_ID__;
const STAGING = "latch-staging-" + __BUILD_ID__;
async function approved() {
  const record = await transactRecord();
  requireEmpty(record, ["downloading"]);
  if (record.target !== __BUILD_ID__)
    throw Error("This release was not approved for installation");
  return record;
}
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const existing = [];
      for (const name of keys.filter(
        (k) => k.startsWith("latch-shell-") && k !== CACHE,
      )) {
        if (await (await caches.open(name)).match("/__latch-installed__"))
          existing.push(name);
      }
      const record = await transactRecord();
      const updating = existing.length > 0 || record?.phase === "downloading";
      if (updating) await approved();
      else if (
        record &&
        (record.phase !== "sealed" || Object.keys(record.values).length)
      )
        throw Error(
          "Existing vault data must be wiped before installing new code",
        );
      // Download into a staging cache, so a failed or interrupted install can never
      // damage a cache that an active worker is serving from.
      const installed =
        keys.includes(CACHE) &&
        !!(await (await caches.open(CACHE)).match("/__latch-installed__"));
      const urls = [...new Set(manifest.map((item) => item.url))];
      await caches.delete(STAGING);
      const staging = await caches.open(STAGING);
      try {
        for (const url of urls) {
          const integrity = self.__LATCH_DIGESTS__?.[url];
          if (!integrity) throw Error("Release integrity metadata is missing");
          const response = await fetch(
            new Request(new URL(url, self.location.origin), {
              cache: "reload",
              integrity,
            }),
          );
          if (
            !response.ok ||
            !(await response.clone().arrayBuffer()).byteLength
          )
            throw Error("Incomplete release download");
          await staging.put(url, response);
        }
        if (updating) await approved();
        const cache = await caches.open(CACHE);
        try {
          for (const url of urls) {
            const response = await staging.match(url);
            if (!response) throw Error("Incomplete release download");
            await cache.put(url, response);
          }
          await cache.put("/__latch-installed__", new Response("installed"));
        } catch (error) {
          // Never delete a cache that was already a complete installation.
          if (!installed) await caches.delete(CACHE);
          throw error;
        }
        if (updating) await self.skipWaiting();
      } finally {
        await caches.delete(STAGING);
      }
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      await transactRecord((record) => {
        if (record?.phase === "downloading") {
          requireEmpty(record, ["downloading"]);
          if (record.target !== __BUILD_ID__)
            throw Error("Release approval changed");
          return {
            ...record,
            phase: "maintenance",
            installedBuild: __BUILD_ID__,
            target: null,
          };
        }
        return record;
      });
      await self.clients.claim();
    })(),
  ),
);
// Shown when the pinned shell is gone (eviction or cleared Cache Storage) but this worker
// is still registered. Static and script-free: it explains, it never repairs by network.
// The vault lives in IndexedDB, not Cache Storage, so it usually survives; offer it as a
// standard whole-vault backup file. It is the stored ciphertext, never decrypted here.
const RESCUE = "/__latch-rescue__";
const PAGE_HEADERS = {
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
async function rescueBackup() {
  try {
    const text = (await transactRecord())?.values?.["qrl-latch-vault-v1"];
    if (typeof text !== "string" || text.length > 1600000) return null;
    const encrypted = JSON.parse(text);
    if (
      encrypted?.format !== "qrl-latch-encrypted" ||
      encrypted.purpose !== "vault"
    )
      return null;
    return JSON.stringify({
      type: "qrl-latch-vault-backup",
      version: 1,
      encrypted,
    });
  } catch {
    return null;
  }
}
async function rescueFile() {
  const backup = await rescueBackup();
  if (!backup)
    return new Response("No stored vault was found", {
      status: 404,
      headers: PAGE_HEADERS,
    });
  return new Response(backup, {
    headers: {
      ...PAGE_HEADERS,
      "Content-Type": "application/json",
      "Content-Disposition":
        'attachment; filename="qrl-latch-vault-rescue.json"',
    },
  });
}
async function recoveryPage() {
  const vault = !!(await rescueBackup());
  const keys = vault
    ? `<h2>Your encrypted vault is still on this device</h2><p>Save a copy of it now, before changing anything else:</p><p><a class="button" href="${RESCUE}" download="qrl-latch-vault-rescue.json">Save encrypted vault file</a></p><p>The file is a normal whole-vault backup, still encrypted with your vault passphrase. Check that it saved, keep it somewhere safe, then restore it into a fresh Latch installation on another device or browser with <strong>Restore an existing vault</strong>. Do not clear this site's data until the restored wallets show the right addresses: clearing deletes the vault stored here.</p>`
    : `<h2>If this installation held keys</h2><p>No stored vault could be read here. Recover your wallets from your encrypted backup on a fresh installation.</p><h2>If this installation holds no keys</h2><p>Clear this site's data in the browser's settings, or remove the Home Screen app and add it again. Then open Latch while online to install it afresh.</p>`;
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QRL Latch – offline files missing</title><style>body{margin:0;background:#0a1720;color:#e6edf1;font:16px/1.5 system-ui,sans-serif}main{max-width:36rem;margin:0 auto;padding:2rem 1.25rem}h1{font-size:1.4rem}h2{font-size:1.05rem;margin-top:1.5rem}code{font-size:.85em;opacity:.7}.button{display:inline-block;padding:.75rem 1.1rem;border-radius:10px;background:#ffa729;color:#0a1720;font-weight:600;text-decoration:none}</style></head><body><main><h1>Latch's offline files are missing</h1><p>The app files this installation saved for offline use are no longer in browser storage, so Latch cannot open. The browser may have evicted them, or its cached data was cleared. Latch does not re-download itself: nothing was fetched from the network.</p>${keys}<p><code>Installed build ${__BUILD_ID__}</code></p></main></body></html>`,
    {
      status: 503,
      headers: { ...PAGE_HEADERS, "Content-Type": "text/html; charset=utf-8" },
    },
  );
}
self.addEventListener("fetch", (event) =>
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const url = new URL(event.request.url);
      if (url.origin !== self.location.origin || event.request.method !== "GET")
        return Response.error();
      const response = await cache.match(
        event.request.mode === "navigate" ? "index.html" : event.request,
        { ignoreSearch: true, ignoreVary: true },
      );
      if (response) return response;
      // Reachable only while the shell is missing, and only as a top-level request.
      if (
        url.pathname === RESCUE &&
        (event.request.mode === "navigate" ||
          event.request.destination === "document")
      )
        return rescueFile();
      if (event.request.mode === "navigate") return recoveryPage();
      return new Response("Resource not included in this offline build", {
        status: 503,
      });
    })(),
  ),
);

// Answer only from this installed worker's manifest and cache. Never repair by network.
self.addEventListener("message", (event) => {
  if (event.data?.type !== "LATCH_CHECK_CACHE" || !event.ports?.[0]) return;
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(CACHE);
        const urls = [...new Set(manifest.map((item) => item.url))];
        let cached = 0;
        for (const url of urls) {
          const response = await cache.match(url, {
            ignoreSearch: true,
            ignoreVary: true,
          });
          if (response?.ok && (await response.arrayBuffer()).byteLength > 0)
            cached++;
        }
        const marker = await cache.match("/__latch-installed__");
        event.ports[0].postMessage({
          type: "LATCH_CACHE_STATUS",
          buildId: __BUILD_ID__,
          total: urls.length,
          cached,
          complete: !!marker && cached === urls.length && urls.length > 0,
        });
      } catch {
        event.ports[0].postMessage({
          type: "LATCH_CACHE_STATUS",
          buildId: __BUILD_ID__,
          total: 0,
          cached: 0,
          complete: false,
        });
      }
    })(),
  );
});

// These network operations exist only in empty maintenance mode, on explicit messages.
self.addEventListener("message", (event) => {
  if (
    !["LATCH_CLIENT_COUNT", "LATCH_RELEASE_CHECK"].includes(event.data?.type) ||
    !event.ports?.[0]
  )
    return;
  event.waitUntil(
    (async () => {
      try {
        const client = await self.clients.get(event.source?.id);
        if (!client || new URL(client.url).origin !== self.location.origin)
          throw Error("Unknown app client");
        const clients = await self.clients.matchAll({
          type: "window",
          includeUncontrolled: true,
        });
        if (event.data.type === "LATCH_CLIENT_COUNT") {
          event.ports[0].postMessage({ count: clients.length });
          return;
        }
        requireEmpty(await transactRecord(), ["maintenance"]);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        try {
          const response = await fetch(
            new URL("/release.json", self.location.origin),
            { cache: "no-store", signal: controller.signal, redirect: "error" },
          );
          if (!response.ok)
            throw Error("Release server did not respond successfully");
          const text = await response.text();
          if (text.length > 4096) throw Error("Invalid release response");
          const release = JSON.parse(text);
          if (!/^0\.1\.0\+[a-f0-9]{12}$/.test(release.buildId))
            throw Error("Invalid release identifier");
          event.ports[0].postMessage({ release });
        } finally {
          clearTimeout(timer);
        }
      } catch (error) {
        event.ports[0].postMessage({
          error: error.message || "Update check failed",
        });
      }
    })(),
  );
});
