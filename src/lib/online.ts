/**
 * Status koneksi untuk seluruh aplikasi (satu sumber, tanpa pustaka).
 * `navigator.onLine` hanya tahu perangkat tersambung ke Wi-Fi/seluler, bukan apakah internetnya hidup; karena itu
 * status "tersambung" dibuktikan dengan permintaan HEAD kecil ke berkas statis (/offline.html, dilayani CDN, murah).
 * Saat offline kita memeriksa lebih sering supaya peringatan cepat hilang begitu sinyal kembali.
 */

export const OFFLINE_MESSAGE = "Tidak ada koneksi internet. Data belum bisa diubah sampai tersambung kembali.";

const CHECK_URL = "/offline.html";
const ONLINE_EVERY_MS = 30_000;
const OFFLINE_EVERY_MS = 4_000;
const TIMEOUT_MS = 5_000;

let offline = false;
let started = false;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

export const isOffline = (): boolean => offline;

export function subscribeOnline(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function set(next: boolean): void {
  if (next === offline) return;
  offline = next;
  listeners.forEach((l) => l());
}

async function verify(): Promise<void> {
  clearTimeout(timer);
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    set(true);
  } else {
    const controller = new AbortController();
    const abort = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      await fetch(`${CHECK_URL}?t=${Date.now()}`, { method: "HEAD", cache: "no-store", signal: controller.signal });
      set(false);
    } catch {
      set(true);
    } finally {
      clearTimeout(abort);
    }
  }
  // Tab yang tersembunyi tidak perlu memeriksa terus; kembali aktif memicu pemeriksaan lagi (visibilitychange).
  if (document.visibilityState === "visible") timer = setTimeout(() => void verify(), offline ? OFFLINE_EVERY_MS : ONLINE_EVERY_MS);
}

/** Dipanggil sekali dari PwaClient. Aman dipanggil berulang (mis. StrictMode). */
export function startConnectivity(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  if (navigator.onLine === false) set(true);
  window.addEventListener("offline", () => { set(true); void verify(); });
  window.addEventListener("online", () => void verify());
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void verify(); });
  timer = setTimeout(() => void verify(), ONLINE_EVERY_MS);
}
