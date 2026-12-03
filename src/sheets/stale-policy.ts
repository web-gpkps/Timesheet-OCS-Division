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
 * `content-length` (upload bukti, form POST, POST tanpa badan mengirim `content-length: 0`), atau `origin`
 * (browser mengirimnya untuk setiap non-GET). Selain itu, dan bila ragu (mis. klien tanpa `sec-fetch-*`): segar.
 * Keputusan otorisasi dan tulis di aksi dengan begitu memakai data seketat sebelum perubahan ini. Sisa yang
 * diterima: fetch GET same-origin ke route handler tampak sama dengan navigasi RSC; route GET hanya membaca.
 */
export function staleAllowed(headers: HeaderReader): boolean {
  for (const marker of ["next-action", "content-type", "content-length", "origin"]) {
    if (headers.get(marker) !== null) return false;
  }
  if (headers.get("rsc") === "1") return true;
  if ((headers.get("accept") ?? "").includes("text/html")) return true;
  return headers.get("sec-fetch-dest") === "empty" && headers.get("sec-fetch-mode") === "cors";
}
