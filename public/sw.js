// Service worker Timesheet OCS. Sengaja kecil dan tanpa pustaka (tanpa Workbox):
//  - halaman TIDAK disimpan (data kerja pegawai privat dan harus selalu segar dari server); tanpa sinyal dibuka /offline.html;
//  - berkas bawaan build (/_next/static, hash di namanya sehingga tidak pernah basi), ikon, dan logo: cache dulu, isi dari jaringan;
//  - /api, aksi server (POST), dan permintaan data RSC tidak disentuh sama sekali.
// Naikkan VERSION bila daftar PRECACHE atau strategi di bawah berubah.
const VERSION = "v1";
const CACHE = `ts-${VERSION}`;
const OFFLINE = "/offline.html";
const PRECACHE = [OFFLINE, "/gapura-logo-putih.png", "/icons/icon-192.png"];
const MAX_ENTRIES = 150;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("ts-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const cacheable = (res) => res && res.ok && res.type === "basic";

async function trim(cache) {
  const keys = await cache.keys();
  const extra = keys.length - MAX_ENTRIES;
  for (let i = 0; i < extra; i++) {
    if (!PRECACHE.some((p) => keys[i].url.endsWith(p))) await cache.delete(keys[i]);
  }
}

async function remember(request, response) {
  const cache = await caches.open(CACHE);
  await cache.put(request, response);
  await trim(cache);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  // Pindah halaman: selalu dari server. Hanya bila jaringan gagal, tampilkan halaman offline.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(() =>
        caches.match(OFFLINE).then((hit) => hit || new Response("Tidak ada koneksi internet.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } })),
      ),
    );
    return;
  }

  // Berkas statis: cache dulu (bernama hash atau jarang berubah), isi dari jaringan.
  const isStatic =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/gapura-logo-putih.png" ||
    url.pathname === "/gapura-logo.png";
  if (isStatic) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (cacheable(res)) event.waitUntil(remember(req, res.clone()).catch(() => undefined));
            return res;
          }),
      ),
    );
  }
});
