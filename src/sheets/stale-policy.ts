/** Segar selama ini; dipakai semua request (render, aksi, route). */
export const MASTER_TTL_MS = 20_000;
/** Lewat TTL tetapi di bawah ini, data master lama hanya boleh dilayani ke render halaman GET (lihat `staleAllowed`). */
export const MASTER_STALE_MS = 10 * 60_000;

export interface HeaderReader {
  get(name: string): string | null;
}

/**
 * Daftar putih: data master basi hanya untuk request yang jelas merupakan render halaman GET, yaitu navigasi
 * atau prefetch RSC (header `rsc: 1`) dan dokumen HTML. Server action (header `next-action`) dan request yang
 * membawa badan (`content-type` atau `content-length`: upload bukti, form POST) tidak pernah. Selain itu, dan
 * bila ragu: segar. Keputusan otorisasi dan tulis di aksi dengan begitu memakai data seketat sebelum perubahan ini.
 */
export function staleAllowed(headers: HeaderReader): boolean {
  if (headers.get("next-action") !== null) return false;
  if (headers.get("content-type")) return false;
  const length = headers.get("content-length");
  if (length && length !== "0") return false;
  if (headers.get("rsc") === "1") return true;
  return (headers.get("accept") ?? "").includes("text/html");
}
