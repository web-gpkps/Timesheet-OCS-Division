/**
 * Mesin sinkronisasi Sheet <-> Supabase (tanpa `server-only` agar bisa diuji dan dipakai skrip).
 *
 * Aturan inti (per BARIS, nomor baris sama di kedua sisi):
 *  - Dasar penggabungan = `synced_hash`: sidik jari sel milik aplikasi saat kedua sisi terakhir sama.
 *  - Sheet == Supabase            -> selaras (hanya catat sidik jarinya).
 *  - Supabase belum berubah       -> edit Sheet masuk ke Supabase.
 *  - Sheet belum berubah          -> perubahan aplikasi dikirim ke Sheet.
 *  - Keduanya berubah (konflik)   -> Supabase menang, konflik dicatat.
 *  - Belum pernah selaras (tanpa dasar): baris baru dari aplikasi (pending) menang; selain itu Sheet menang. Dengan
 *    begitu Sheet yang masih dipakai langsung tidak pernah tertimpa data DB yang basi saat masa peralihan.
 *  - Kolom rumus manager (`formulaCols`) tidak pernah dibaca sebagai data, disalin, atau ditulis.
 *  - Penjaga perubahan massal: bila satu putaran akan mengubah terlalu banyak baris, putaran dibatalkan
 *    tanpa menulis apa pun (mencegah baris yang bergeser/dihapus massal merusak data).
 */
import { createHash } from "node:crypto";
import type { MirrorTab } from "../sheets/mirror-map";
import { parseRange, type CellValue, type RangeUpdate, type SheetsTransport } from "../sheets/transport";

export interface DbSide {
  call<T>(name: string, body: Record<string, unknown>): Promise<T>;
}

export interface SyncStats {
  tab: string;
  checked: number;
  adopted: number;
  fromSheet: number;
  toSheet: number;
  conflicts: number;
}

export class MassChangeError extends Error {
  constructor(tab: string, count: number, limit: number) {
    super(`Sinkronisasi ${tab} dibatalkan: ${count} baris akan berubah sekaligus (batas ${limit}). Periksa Sheet (baris bergeser/dihapus?).`);
    this.name = "MassChangeError";
  }
}

// ── Sel milik aplikasi dan sidik jarinya ─────────────────────────────────────────────────────────────

/** Lebar kolom yang dicermin (dari `importRange`, mis. A1:V3004 -> 22). */
export function mirrorWidth(tab: MirrorTab): number {
  return parseRange(`${tab.tab}!${tab.importRange}`).endCol;
}

const isBlank = (v: CellValue | undefined | null): boolean => v === undefined || v === null || v === "";

/** Sel yang dimiliki aplikasi: kolom rumus dikosongkan, dipotong di lebar cermin, ujung kosong dibuang. */
export function ownedCells(tab: MirrorTab, cells: readonly CellValue[]): CellValue[] {
  const width = mirrorWidth(tab);
  const out: CellValue[] = [];
  for (let c = 1; c <= Math.min(width, cells.length); c++) {
    const inFormula = tab.formulaCols.some(([from, to]) => c >= from && c <= to);
    out.push(inFormula || isBlank(cells[c - 1]) ? "" : (cells[c - 1] as CellValue));
  }
  while (out.length > 0 && isBlank(out[out.length - 1])) out.pop();
  return out;
}

export const hashCells = (cells: readonly CellValue[]): string =>
  createHash("sha1").update(JSON.stringify(cells)).digest("hex").slice(0, 20);

// ── Keputusan satu baris ─────────────────────────────────────────────────────────────────────────────

export type Decision = "sama" | "adopsi" | "dari-sheet" | "ke-sheet" | "konflik";

/**
 * @param base sidik jari saat terakhir selaras (null = belum pernah).
 * @param pending aplikasi mengubah baris ini dan belum dikirim ke Sheet.
 */
export function decide(mode: MirrorTab["mode"], sheetHash: string, dbHash: string, base: string | null, pending = false): Decision {
  if (sheetHash === dbHash) return base === sheetHash ? "sama" : "adopsi";
  if (mode === "dari-sheet") return "dari-sheet"; // Tab hitung manager: Sheet yang benar.
  if (base === null) return pending ? "ke-sheet" : "dari-sheet"; // belum pernah selaras
  if (mode === "ke-sheet") return "ke-sheet"; // Sheet hanya cermin: sesudah selaras, apa pun di Sheet ditimpa.
  if (dbHash === base) return "dari-sheet"; // aplikasi belum berubah, Sheet berubah
  if (sheetHash === base) return "ke-sheet"; // Sheet belum berubah, aplikasi berubah
  return "konflik"; // keduanya berubah
}

// ── Sisi Sheet ───────────────────────────────────────────────────────────────────────────────────────

function lastColLetters(width: number): string {
  let n = width;
  let out = "";
  while (n > 0) {
    out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Kelompokkan nomor baris berurutan menjadi blok [awal, akhir]. */
function blocks(rows: readonly number[]): [number, number][] {
  const sorted = [...new Set(rows)].sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (const row of sorted) {
    const last = out[out.length - 1];
    if (last && row === last[1] + 1) last[1] = row;
    else out.push([row, row]);
  }
  return out;
}

export class SheetSide {
  constructor(private readonly transport: SheetsTransport) {}

  /** Baca baris tertentu (dalam satu panggilan batchGet). */
  async readRows(tab: MirrorTab, rows: readonly number[]): Promise<Map<number, CellValue[]>> {
    const result = new Map<number, CellValue[]>();
    if (rows.length === 0) return result;
    const last = lastColLetters(mirrorWidth(tab));
    const list = blocks(rows);
    const ranges = list.map(([a, b]) => `'${tab.tab}'!A${a}:${last}${b}`);
    const data = this.transport.readRanges
      ? await this.transport.readRanges(ranges)
      : await Promise.all(ranges.map((range) => this.transport.readRange(range)));
    list.forEach(([a, b], i) => {
      const block = data[i] ?? [];
      for (let row = a; row <= b; row++) result.set(row, block[row - a] ?? []);
    });
    return result;
  }

  /** Baca seluruh bagian tab yang dicermin. */
  async readAll(tab: MirrorTab): Promise<Map<number, CellValue[]>> {
    const values = await this.transport.readRange(`'${tab.tab}'!${tab.importRange}`);
    return new Map(values.map((cells, index) => [index + 1, cells] as const));
  }

  /** Tulis hanya kolom non-rumus; sel yang dikosongkan ikut ditulis "" supaya tidak tertinggal nilai lama. */
  async writeRows(tab: MirrorTab, rows: readonly (readonly [number, CellValue[]])[]): Promise<void> {
    const width = mirrorWidth(tab);
    // Segmen kolom non-rumus: [dari, sampai]
    const spans: [number, number][] = [];
    let start = 1;
    for (const [from, to] of [...tab.formulaCols].sort((a, b) => a[0] - b[0])) {
      if (from > start) spans.push([start, from - 1]);
      start = Math.max(start, to + 1);
    }
    if (start <= width) spans.push([start, width]);

    const updates: RangeUpdate[] = [];
    for (const [row, cells] of rows) {
      for (const [from, to] of spans) {
        const values: CellValue[] = [];
        for (let c = from; c <= to; c++) values.push(isBlank(cells[c - 1]) ? "" : (cells[c - 1] as CellValue));
        updates.push({ range: `'${tab.tab}'!${lastColLetters(from)}${row}:${lastColLetters(to)}${row}`, values: [values] });
      }
    }
    // Jaga ukuran satu permintaan.
    for (let i = 0; i < updates.length; i += 400) await this.transport.writeRanges(updates.slice(i, i + 400));
  }
}

// ── Rekonsiliasi ─────────────────────────────────────────────────────────────────────────────────────

interface DbRow {
  cells: CellValue[];
  hash: string | null;
  rev: number;
  pending: boolean;
}

const massLimit = (known: number): number => Math.max(30, Math.ceil(known * 0.15));

interface Plan {
  adopt: [number, string, number][]; // [row, hash, rev]
  fromSheet: { row: number; cells: CellValue[]; hash: string; expect_rev: number }[];
  toSheet: { row: number; cells: CellValue[]; hash: string; rev: number }[];
  conflicts: { row: number; sheet: CellValue[]; db: CellValue[] }[];
}

function plan(tab: MirrorTab, rows: Iterable<number>, sheet: Map<number, CellValue[]>, db: Map<number, DbRow>): Plan {
  const out: Plan = { adopt: [], fromSheet: [], toSheet: [], conflicts: [] };
  for (const row of rows) {
    const s = ownedCells(tab, sheet.get(row) ?? []);
    const dbRow = db.get(row) ?? { cells: [], hash: null, rev: 0, pending: false };
    const d = ownedCells(tab, dbRow.cells);
    if (s.length === 0 && d.length === 0) continue; // kosong di kedua sisi: tidak ada yang dicatat
    const hs = hashCells(s);
    const hd = hashCells(d);
    const decision = decide(tab.mode, hs, hd, dbRow.hash, dbRow.pending);
    if (decision === "sama") continue;
    if (decision === "adopsi") out.adopt.push([row, hs, dbRow.rev]);
    else if (decision === "dari-sheet") out.fromSheet.push({ row, cells: s, hash: hs, expect_rev: dbRow.rev });
    else if (decision === "ke-sheet") out.toSheet.push({ row, cells: d, hash: hd, rev: dbRow.rev });
    else {
      out.toSheet.push({ row, cells: d, hash: hd, rev: dbRow.rev });
      out.conflicts.push({ row, sheet: s, db: d });
    }
  }
  return out;
}

async function execute(db: DbSide, sheetSide: SheetSide, tab: MirrorTab, p: Plan, checked: number): Promise<SyncStats> {
  const stats: SyncStats = {
    tab: tab.tab,
    checked,
    adopted: p.adopt.length,
    fromSheet: p.fromSheet.length,
    toSheet: p.toSheet.length,
    conflicts: p.conflicts.length,
  };
  if (p.adopt.length) {
    for (let i = 0; i < p.adopt.length; i += 400) {
      await db.call("ts_mark_synced", { p_tab: tab.tab, p_rows: p.adopt.slice(i, i + 400) });
    }
  }
  for (let i = 0; i < p.fromSheet.length; i += 200) {
    await db.call("ts_import", { p_tab: tab.tab, p_rows: p.fromSheet.slice(i, i + 200) });
  }
  for (const c of p.conflicts) {
    await db.call("ts_conflict", { p_tab: tab.tab, p_row: c.row, p_sheet: c.sheet, p_db: c.db });
  }
  if (p.toSheet.length) {
    await sheetSide.writeRows(tab, p.toSheet.map((r) => [r.row, r.cells] as const));
    // Verifikasi tulisan sebelum mengakui: batas waktu bukan berarti berhasil.
    const verify = await sheetSide.readRows(tab, p.toSheet.map((r) => r.row));
    const confirmed = p.toSheet.filter((r) => hashCells(ownedCells(tab, verify.get(r.row) ?? [])) === r.hash);
    if (confirmed.length !== p.toSheet.length) {
      throw new Error(`Verifikasi tulis ke Sheet gagal untuk ${p.toSheet.length - confirmed.length} baris di ${tab.tab}.`);
    }
    for (let i = 0; i < confirmed.length; i += 400) {
      await db.call("ts_mark_synced", {
        p_tab: tab.tab,
        p_rows: confirmed.slice(i, i + 400).map((r) => [r.row, r.hash, r.rev]),
      });
    }
  }
  return stats;
}

const toDbMap = (rows: [number, CellValue[], string | null, boolean, number][]): Map<number, DbRow> =>
  new Map(rows.map(([row, cells, hash, pending, rev]) => [row, { cells, hash, rev, pending }] as const));

/** Rekonsiliasi baris tertentu (jalur cepat: edit Sheet dan baris pending). Membaca hanya baris itu. */
export async function reconcileRows(db: DbSide, sheetSide: SheetSide, tab: MirrorTab, rows: readonly number[]): Promise<SyncStats> {
  const unique = [...new Set(rows)].filter((r) => r >= 1);
  if (unique.length === 0) return { tab: tab.tab, checked: 0, adopted: 0, fromSheet: 0, toSheet: 0, conflicts: 0 };
  const [sheet, dbRows] = await Promise.all([
    sheetSide.readRows(tab, unique),
    db.call<[number, CellValue[], string | null, boolean, number][]>("ts_rows", { p_tab: tab.tab, p_rows: unique }),
  ]);
  const p = plan(tab, unique, sheet, toDbMap(dbRows));
  const limit = massLimit(unique.length);
  if (p.fromSheet.length + p.toSheet.length > Math.max(limit, 400)) {
    throw new MassChangeError(tab.tab, p.fromSheet.length + p.toSheet.length, Math.max(limit, 400));
  }
  return execute(db, sheetSide, tab, p, unique.length);
}

/**
 * Rekonsiliasi penuh satu tab. `dbSnapshot` = isi tab di Supabase (dari transport berpenghitung revisi) dan
 * sidik jari dasar diambil lewat `ts_hashes`.
 */
export async function reconcileTab(
  db: DbSide,
  sheetSide: SheetSide,
  tab: MirrorTab,
  dbSnapshot: (tab: string) => Promise<CellValue[][]>,
): Promise<SyncStats> {
  const [sheet, snapshot, hashes] = await Promise.all([
    sheetSide.readAll(tab),
    dbSnapshot(tab.tab),
    db.call<[number, string | null, boolean][]>("ts_hashes", { p_tab: tab.tab }),
  ]);
  const base = new Map(hashes.map(([row, hash, pending]) => [row, { hash, pending }] as const));
  const revs = await db.call<[number, CellValue[], string | null, boolean, number][]>("ts_rows", {
    p_tab: tab.tab,
    p_rows: [...new Set([...sheet.keys(), ...snapshot.map((_, i) => i + 1)])].filter((r) => r >= 1 && (sheet.get(r)?.length || snapshot[r - 1]?.length)),
  });
  const dbRows = new Map<number, DbRow>();
  for (const [row, , , , rev] of revs) {
    const b = base.get(row);
    dbRows.set(row, { cells: snapshot[row - 1] ?? [], hash: b?.hash ?? null, rev, pending: b?.pending ?? false });
  }
  const rows = new Set([...dbRows.keys()]);
  const p = plan(tab, rows, sheet, dbRows);
  const known = [...dbRows.values()].filter((r) => r.cells.length > 0).length;
  const limit = massLimit(known);
  if (p.fromSheet.length + p.toSheet.length > limit) throw new MassChangeError(tab.tab, p.fromSheet.length + p.toSheet.length, limit);
  return execute(db, sheetSide, tab, p, rows.size);
}
