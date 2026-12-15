import { parseClock } from "@/lib/time";

/**
 * Update progress sebuah pekerjaan, disimpan di kolom "Detail Progress" (V) pada Input Harian.
 * Satu update satu baris di dalam sel, supaya terbaca langsung di Sheet:
 *
 *   2026-12-07 10:15:32 | 40% | Sudah cek 8 dari 14 laporan
 *   2026-12-07 10:40:05 | 60% | Draft dikirim : https://drive.google.com/a https://drive.google.com/b
 *
 * Link evidence opsional, ditulis setelah " : " dan dipisah spasi bila lebih dari satu.
 *
 * Waktunya dicatat server (WIB), bukan diketik pegawai. Waktu itu juga menjadi pengenal update
 * saat diubah atau dihapus, jadi tidak ada ID terpisah yang bisa tidak sinkron.
 */
export interface ProgressUpdate {
  /** `YYYY-MM-DD HH:mm:ss` WIB, dicatat server. */
  at: string;
  /** 0–100. */
  pct: number;
  text: string;
  /**
   * Link evidence untuk update ini (opsional). Aplikasi hanya menyimpan satu per update (yang baru
   * menggantikan yang lama); data lama yang berisi beberapa link tetap terbaca. Link yang sama juga ada di Bukti pekerjaan.
   */
  links: string[];
  /**
   * Hanya untuk tampilan (tidak disimpan di Sheet): id sesi pemilik update ini bila update itu berasal dari sesi sebelumnya
   * pada satu pekerjaan yang digabung. Kosong = milik sesi yang sedang ditampilkan. Dipakai agar Ubah/Hapus/Evidence
   * menuju baris yang benar.
   */
  owner?: string;
}

export const MAX_PROGRESS_TEXT = 300;
/** Menjaga isi sel jauh di bawah batas 50.000 karakter milik Google Sheets. */
export const MAX_PROGRESS_UPDATES = 80;
export const PROGRESS_STEP = 5;

// Format baru "keterangan : link"; format lama "keterangan | bukti: link" tetap terbaca.
const LINE = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) \| (\d{1,3})% \| ([\s\S]*?)(?:(?: \| bukti: | : )(https?:\/\/\S+(?: https?:\/\/\S+)*))?$/;

export function parseProgress(cell: string): ProgressUpdate[] {
  const out: ProgressUpdate[] = [];
  for (const line of cell.split(/\r?\n/)) {
    const m = LINE.exec(line.trim());
    if (!m) continue;
    const pct = Number(m[2]);
    if (pct > 100) continue;
    out.push({ at: m[1]!, pct, text: m[3]!.trim(), links: m[4] ? m[4].split(" ") : [] });
  }
  return out;
}

export function serializeProgress(list: readonly ProgressUpdate[]): string {
  return list
    .map((u) => `${u.at} | ${u.pct}% | ${oneLine(u.text)}${u.links.length ? ` : ${u.links.join(" ")}` : ""}`)
    .join("\n");
}

/** Satu baris, dan tanpa penanda evidence (" : http..." atau "| bukti:") supaya teks pegawai tidak bisa menyamar sebagai evidence. */
const oneLine = (text: string): string =>
  text
    .replace(/\s+/g, " ")
    .replace(/\|\s*bukti:/gi, "/ bukti:")
    .replace(/\s:\s+(?=https?:\/\/)/gi, " - ")
    .trim();

/** Persen terakhir yang dilaporkan; null bila belum ada update. */
export function latestProgress(list: readonly ProgressUpdate[]): ProgressUpdate | null {
  return list.length === 0 ? null : list[list.length - 1]!;
}

export interface ProgressInput {
  text: string;
  pct: number;
  /** Link evidence yang sudah tersimpan di Bukti pekerjaan (hasil upload file), ditautkan ke update ini. Opsional. */
  link?: string;
}

export function validateProgress(raw: unknown): { ok: true; value: ProgressInput } | { ok: false; errors: Record<string, string> } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, errors: { form: "Data tidak valid." } };
  }
  const r = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const text = typeof r.text === "string" ? oneLine(r.text) : "";
  if (!text) errors.text = "Tulis progress yang sudah dikerjakan.";
  else if (text.length > MAX_PROGRESS_TEXT) errors.text = `Maksimal ${MAX_PROGRESS_TEXT} karakter.`;
  const pct = typeof r.pct === "number" ? Math.round(r.pct) : Number.NaN;
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) errors.pct = "Persen harus 0 sampai 100.";
  if (Object.keys(errors).length) return { ok: false, errors };
  const link = typeof r.link === "string" ? r.link.trim() : "";
  if (link.length > 2000) return { ok: false, errors: { form: "Link evidence terlalu panjang." } };
  return { ok: true, value: link ? { text, pct, link } : { text, pct } };
}

/** `YYYY-MM-DD HH:mm:ss` dari epoch ms, ditambah `bump` detik (untuk menghindari kembar). Waktu WIB. */
export function stampAt(epoch: number): string {
  const d = new Date(epoch + 7 * 3600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

/** Stempel yang belum dipakai: bila detik ini sudah ada, maju satu detik. */
export function uniqueStamp(epoch: number, list: readonly ProgressUpdate[]): string {
  const used = new Set(list.map((u) => u.at));
  let at = stampAt(epoch);
  for (let i = 1; used.has(at) && i < 120; i++) at = stampAt(epoch + i * 1000);
  return at;
}

/** Jam `HH:mm` dari stempel. */
export const clockOf = (at: string): string => at.slice(11, 16);
export const dateOf = (at: string): string => at.slice(0, 10);
/** Detik sejak tengah malam dari stempel, untuk dihitung terhadap jam mulai pekerjaan. */
export const secsOf = (at: string): number => parseClock(at.slice(11, 16)) ?? 0;
