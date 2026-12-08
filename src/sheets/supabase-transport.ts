import { parseRange, type CellValue, type RangeUpdate, type SheetsTransport } from "./transport";

/**
 * Penyimpanan utama di Supabase, dengan permukaan yang sama seperti spreadsheet (`SheetsTransport`):
 * seluruh kode di `src/data` tidak tahu bedanya.
 *
 * Hemat egress: tiap tab disalin ke memori instance dan hanya diunduh ulang bila penghitung revisi
 * tab itu berubah (`ts_read(tab, since)` menjawab beberapa byte bila tidak ada yang baru). Tulisan
 * lewat transport ini langsung ditambal ke salinan lokal selama tidak ada penulis lain di antaranya,
 * jadi menyimpan sesuatu tidak memicu unduhan ulang satu tab penuh.
 *
 * Keamanan: kunci server (`sb_secret_…` / service_role) hanya dipakai di sini, di sisi server. Tabel
 * tidak terbuka untuk anon/authenticated; hanya fungsi `ts_*` yang bisa dijalankan kunci ini.
 */

export interface SupabaseTransportConfig {
  url: string;
  serverKey: string;
  /** Untuk uji: mengganti fetch. */
  fetchImpl?: typeof fetch;
}

type Op =
  | { op: "set"; tab: string; row: number; col: number; rows: CellValue[][] }
  | { op: "clear"; tab: string; row_from: number; row_to: number; col_from: number; col_to: number }
  | { op: "append"; tab: string; rows: CellValue[][] };

interface TabCache {
  rev: number;
  rows: Map<number, CellValue[]>;
}

const MAX_COL = 120;
const MAX_ROW = 20000;

const blank = (v: CellValue | undefined): boolean => v === undefined || v === "" || v === null;

function trim(cells: CellValue[]): CellValue[] {
  let n = cells.length;
  while (n > 0 && blank(cells[n - 1])) n--;
  return n === cells.length ? cells : cells.slice(0, n);
}

function splice(cells: CellValue[], col: number, values: readonly CellValue[]): CellValue[] {
  const out = cells.slice();
  while (out.length < col - 1) out.push("");
  values.forEach((v, i) => {
    out[col - 1 + i] = v;
  });
  return trim(out);
}

/** Salinan lokal dari efek `ts_apply`; harus sama dengan fungsi SQL-nya. */
function applyLocal(cache: TabCache, op: Op): void {
  if (op.op === "set") {
    op.rows.forEach((values, i) => {
      const row = op.row + i;
      const next = splice(cache.rows.get(row) ?? [], op.col, values);
      if (next.length === 0) cache.rows.delete(row);
      else cache.rows.set(row, next);
    });
  } else if (op.op === "clear") {
    for (const [row, cells] of [...cache.rows]) {
      if (row < op.row_from || row > op.row_to) continue;
      const to = Math.min(op.col_to, cells.length);
      if (to < op.col_from) continue;
      const next = splice(cells, op.col_from, Array<CellValue>(to - op.col_from + 1).fill(""));
      if (next.length === 0) cache.rows.delete(row);
      else cache.rows.set(row, next);
    }
  } else {
    let last = 0;
    for (const [row, cells] of cache.rows) if (cells.length > 0 && row > last) last = row;
    op.rows.forEach((values, i) => {
      const next = trim([...values]);
      if (next.length === 0) cache.rows.delete(last + 1 + i);
      else cache.rows.set(last + 1 + i, next);
    });
  }
}

export class SupabaseTransport implements SheetsTransport {
  private readonly url: string;
  private readonly serverKey: string;
  private readonly fetchImpl: typeof fetch;
  private readonly tabs = new Map<string, TabCache>();
  private readonly inflight = new Map<string, Promise<TabCache>>();

  constructor(config: SupabaseTransportConfig) {
    if (!/^https:\/\//.test(config.url) && !/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(config.url)) {
      throw new Error("SUPABASE_URL tidak valid (wajib https).");
    }
    if (!config.serverKey) throw new Error("Kunci server Supabase belum diisi.");
    this.url = config.url.replace(/\/$/, "");
    this.serverKey = config.serverKey;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  private async rpc<T>(name: string, body: Record<string, unknown>): Promise<T> {
    // Kunci format baru (sb_secret_…) bukan JWT: hanya header apikey. Kunci service_role lama butuh Bearer juga.
    const headers: Record<string, string> = { apikey: this.serverKey, "Content-Type": "application/json" };
    if (!this.serverKey.startsWith("sb_secret_")) headers.Authorization = `Bearer ${this.serverKey}`;
    const response = await this.fetchImpl(`${this.url}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      const detail = (await response.json().catch(() => ({}))) as { message?: string };
      throw new Error(`Database ${name} gagal (${response.status})${detail.message ? `: ${detail.message}` : ""}`);
    }
    const text = await response.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  /** Pastikan salinan lokal tab setara dengan database: tanya rev dulu, unduh hanya bila berubah. */
  private load(tab: string): Promise<TabCache> {
    const running = this.inflight.get(tab);
    if (running) return running;
    const job = (async () => {
      const cached = this.tabs.get(tab);
      const result = await this.rpc<{ rev: number; rows?: [number, CellValue[]][]; delta?: [number, CellValue[]][] }>("ts_read", {
        p_tab: tab,
        p_since: cached ? cached.rev : null,
      });
      if (cached && !result.rows && !result.delta) return cached; // tidak ada yang baru
      if (cached && result.delta) {
        // Hanya baris yang berubah yang diunduh; baris kosong berarti dikosongkan.
        for (const [row, cells] of result.delta) {
          if (cells.length === 0) cached.rows.delete(row);
          else cached.rows.set(row, cells);
        }
        cached.rev = result.rev;
        return cached;
      }
      const fresh: TabCache = { rev: result.rev, rows: new Map(result.rows ?? []) };
      this.tabs.set(tab, fresh);
      return fresh;
    })().finally(() => this.inflight.delete(tab));
    this.inflight.set(tab, job);
    return job;
  }

  private slice(cache: TabCache, range: string): CellValue[][] {
    const r = parseRange(range);
    const lastRow = Math.min(r.endRow, MAX_ROW);
    let highest = 0;
    for (const row of cache.rows.keys()) if (row > highest) highest = row;
    const out: CellValue[][] = [];
    for (let row = r.startRow; row <= Math.min(lastRow, highest); row++) {
      const source = cache.rows.get(row) ?? [];
      const cells: CellValue[] = [];
      const lastCol = Math.min(r.endCol, Math.max(source.length, r.startCol));
      for (let col = r.startCol; col <= lastCol; col++) cells.push(source[col - 1] ?? "");
      while (cells.length > 0 && blank(cells[cells.length - 1])) cells.pop();
      out.push(cells);
    }
    while (out.length > 0 && out[out.length - 1]!.length === 0) out.pop();
    return out;
  }

  async readRange(range: string): Promise<CellValue[][]> {
    const cache = await this.load(parseRange(range).tab);
    return this.slice(cache, range);
  }

  async readRanges(ranges: readonly string[]): Promise<CellValue[][][]> {
    const tabs = [...new Set(ranges.map((range) => parseRange(range).tab))];
    const loaded = new Map(await Promise.all(tabs.map(async (tab) => [tab, await this.load(tab)] as const)));
    return ranges.map((range) => this.slice(loaded.get(parseRange(range).tab)!, range));
  }

  private async apply(ops: Op[]): Promise<void> {
    if (ops.length === 0) return;
    const before = new Map<string, TabCache | undefined>(
      [...new Set(ops.map((op) => op.tab))].map((tab) => [tab, this.tabs.get(tab)]),
    );
    const revs = await this.rpc<Record<string, number>>("ts_apply", { p_ops: ops });
    for (const [tab, rev] of Object.entries(revs)) {
      const cache = before.get(tab);
      // Hanya bila tidak ada penulis lain di antara salinan kita dan tulisan ini (rev naik tepat satu).
      if (cache && cache.rev === rev - 1 && this.tabs.get(tab) === cache) {
        for (const op of ops) if (op.tab === tab) applyLocal(cache, op);
        cache.rev = rev;
      } else {
        this.tabs.delete(tab);
      }
    }
  }

  async writeRanges(updates: readonly RangeUpdate[]): Promise<void> {
    const ops: Op[] = updates.map((u) => {
      const r = parseRange(u.range);
      if (r.endCol - r.startCol + 1 > MAX_COL && Number.isFinite(r.endCol)) throw new Error(`Range terlalu lebar: ${u.range}`);
      return { op: "set", tab: r.tab, row: r.startRow, col: r.startCol, rows: u.values.map((row) => [...row]) };
    });
    await this.apply(ops);
  }

  async appendRows(tab: string, values: readonly CellValue[][]): Promise<void> {
    if (values.length === 0) return;
    await this.apply([{ op: "append", tab, rows: values.map((row) => [...row]) }]);
  }

  async clearRanges(ranges: readonly string[]): Promise<void> {
    await this.apply(
      ranges.map((range) => {
        const r = parseRange(range);
        return {
          op: "clear",
          tab: r.tab,
          row_from: r.startRow,
          row_to: Math.min(r.endRow, MAX_ROW),
          col_from: r.startCol,
          col_to: Math.min(r.endCol, MAX_COL),
        } as Op;
      }),
    );
  }

  /** Baris terakhir yang terisi (terbaru dulu), tanpa mengunduh seluruh tab. */
  async tail(tab: string, limit: number): Promise<CellValue[][]> {
    const rows = await this.rpc<[number, CellValue[]][]>("ts_tail", { p_tab: tab, p_limit: limit });
    return rows.map(([, cells]) => cells);
  }

  /** Skrip dan sinkronisasi: perubahan baris sejak rev tertentu. */
  changes(tab: string, since: number): Promise<{ rev: number; rows: [number, CellValue[]][] }> {
    return this.rpc("ts_changes", { p_tab: tab, p_since: since });
  }

  /** Skrip dan sinkronisasi: panggil fungsi database lain yang diizinkan. */
  call<T>(name: string, body: Record<string, unknown>): Promise<T> {
    return this.rpc<T>(name, body);
  }
}
