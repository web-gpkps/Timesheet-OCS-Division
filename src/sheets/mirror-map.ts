/**
 * Peta cermin Sheet <-> Supabase. Bebas `server-only` agar skrip dan sinkronisasi memakai nilai yang sama.
 *
 * - `mode`:
 *   - "dua-arah": edit di Sheet masuk ke Supabase dan sebaliknya (hanya kolom milik aplikasi, di luar `formulaCols`).
 *   - "ke-sheet": Supabase -> Sheet saja (mis. Log Aktivitas).
 *   - "dari-sheet": Sheet -> Supabase saja (tab hitung milik manager yang hanya dibaca aplikasi).
 * - `formulaCols`: kolom [dari, sampai] (1 = A) berisi rumus manager. Tidak pernah disalin atau ditulis.
 * - `importRange`: bagian Sheet yang dibaca saat impor/rekonsiliasi (bukan batas data aplikasi).
 */
import { INPUT_LAST_ROW, TAB } from "./config";

export type MirrorMode = "dua-arah" | "ke-sheet" | "dari-sheet";

export interface MirrorTab {
  tab: string;
  mode: MirrorMode;
  importRange: string;
  formulaCols: readonly (readonly [number, number])[];
  /** Baris pertama data (baris di atasnya adalah judul/rancangan manager). */
  firstRow: number;
}

export const MIRROR_TABS: readonly MirrorTab[] = [
  { tab: TAB.input, mode: "dua-arah", importRange: `A1:V${INPUT_LAST_ROW}`, formulaCols: [[7, 7], [11, 15]], firstRow: 5 },
  { tab: TAB.pegawai, mode: "dua-arah", importRange: "A1:D12", formulaCols: [[1, 1]], firstRow: 5 },
  { tab: TAB.kegiatan, mode: "dua-arah", importRange: "A1:G73", formulaCols: [], firstRow: 5 },
  { tab: TAB.libur, mode: "dua-arah", importRange: "A1:C44", formulaCols: [], firstRow: 5 },
  { tab: TAB.laporan, mode: "dari-sheet", importRange: "A1:H40", formulaCols: [], firstRow: 1 },
  { tab: TAB.todo, mode: "dua-arah", importRange: "A1:H5000", formulaCols: [], firstRow: 2 },
  { tab: TAB.jadwal, mode: "dua-arah", importRange: "A1:P2000", formulaCols: [], firstRow: 2 },
  { tab: TAB.rutinSelesai, mode: "dua-arah", importRange: "A1:G20000", formulaCols: [], firstRow: 2 },
  { tab: TAB.log, mode: "ke-sheet", importRange: "A1:E20000", formulaCols: [], firstRow: 2 },
];
