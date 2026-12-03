/** Segar selama ini; dipakai semua request (render, aksi, route). */
export const MASTER_TTL_MS = 20_000;
/** Lewat TTL tetapi di bawah ini, data master lama hanya boleh dilayani ke render halaman GET (lihat `staleAllowed`). */
export const MASTER_STALE_MS = 10 * 60_000;

export interface HeaderReader {
  get(name: string): string | null;
}

/**
 * Daftar putih: data master basi hanya untuk request yang jelas merupakan render halaman GET.
 *
 * Next menghapus header `rsc` dari `headers()`, jadi navigasi dan prefetch RSC dikenali dari bentuk fetch browser
 * (`sec-fetch-mode: cors`, `sec-fetch-dest: empty`) tanpa tanda badan; dokumen dikenali dari `accept: text/html`.
 * Apa pun yang punya tanda bukan-GET ditolak lebih dulu: `next-action` (server action), `content-type`,
 * `content-length` (upload bukti, form POST, POST tanpa badan mengirim `content-length: 0`),
 * `transfer-encoding` (badan chunked tanpa `content-length`), atau `origin`
 * (browser mengirimnya untuk setiap non-GET). Header hanyalah tebakan dan bisa dipalsukan oleh klien sengaja, maka
 * ini lapis kedua; lapis pertama adalah `FreshRequests` di bawah. Selain itu, dan bila ragu (mis. klien tanpa `sec-fetch-*`): segar.
 * Keputusan otorisasi dan tulis di aksi dengan begitu memakai data seketat sebelum perubahan ini. Sisa yang
 * diterima: fetch GET same-origin ke route handler tampak sama dengan navigasi RSC; route GET hanya membaca.
 */
export function staleAllowed(headers: HeaderReader): boolean {
  for (const marker of ["next-action", "content-type", "content-length", "transfer-encoding", "origin"]) {
    if (headers.get(marker) !== null) return false;
  }
  if (headers.get("rsc") === "1") return true;
  if ((headers.get("accept") ?? "").includes("text/html")) return true;
  return headers.get("sec-fetch-dest") === "empty" && headers.get("sec-fetch-mode") === "cors";
}

/**
 * Penanda eksplisit per request, dipasang oleh route handler non-GET sebelum autentikasi (`requireFreshMaster`).
 * Kunci request adalah objek yang identitasnya stabil sepanjang satu request (promise `cookies()`). Server action
 * tidak perlu penanda: Next hanya mengirimnya ke fungsi aksi bila header `next-action` ada, dan header itu ditolak
 * oleh `staleAllowed`. Request yang kuncinya tidak diketahui dianggap wajib segar.
 */
export class FreshRequests {
  private readonly marked = new WeakSet<object>();

  require(key: object | undefined): void {
    if (key !== undefined) this.marked.add(key);
  }

  required(key: object | undefined): boolean {
    return key === undefined || this.marked.has(key);
  }
}

/** Keputusan akhir: penanda eksplisit menang atas header; header hanya lapis kedua. */
export function mayServeStale(headers: HeaderReader, requests: FreshRequests, key: object | undefined): boolean {
  return !requests.required(key) && staleAllowed(headers);
}
