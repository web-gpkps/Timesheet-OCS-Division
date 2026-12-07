import {
  parseRange,
  type CellValue,
  type RangeUpdate,
  type ReadOptions,
  type SheetsTransport,
} from "./transport";

/** Pembacaan ke Google yang sedang berjalan dibagi; hasil terakhir yang baik disimpan sebagai cadangan. */
interface Remembered {
  at: number;
  rows: CellValue[][];
}

interface Flight {
  tab: string;
  promise: Promise<CellValue[][]>;
}

interface Queued {
  range: string;
  resolve: (rows: CellValue[][]) => void;
  reject: (error: unknown) => void;
}

export interface CachingOptions {
  /** Maksimum pembacaan nyata ke Google per menit sebelum cadangan dipakai (batas Google ±60). */
  readsPerMinute?: number;
  /** Cadangan lebih tua dari ini tidak dipakai lagi. */
  staleLimitMs?: number;
  now?: () => number;
  /** Menitipkan penyegaran latar ke runtime supaya tidak terputus saat respons selesai (di Next: `after`). */
  background?: (task: Promise<unknown>) => void;
  /** Dipanggil setiap kali sebuah baca dijawab dengan data basi, supaya halaman bisa meminta penyegaran. */
  onStale?: () => void;
}

/** `'Input Harian'!A5:U3004` → `Input Harian`. Range tanpa tanda seru dianggap nama tab itu sendiri. */
function tabOf(range: string): string {
  const bang = range.lastIndexOf("!");
  return (bang < 0 ? range : range.slice(0, bang)).replace(/^'(.*)'$/, "$1");
}

/**
 * Pelindung kuota Google Sheets (±60 pembacaan/menit per service account).
 *
 * - Pembacaan yang sedang berjalan untuk range yang sama dibagi (10 tab = 1 request).
 * - Semua pembacaan yang perlu ke Google dalam satu tick digabung menjadi satu `readRanges`
 *   (satu `batchGet`), dan satu gabungan dihitung satu pembacaan.
 * - Pembacaan yang meminta `cacheMs` memakai hasil yang masih segar tanpa ke Google.
 * - Dengan `staleMs`, hasil yang lewat `cacheMs` tetap dikembalikan seketika sementara satu penyegaran
 *   berjalan di latar; selama penyegaran itu berjalan, pembaca lain menunggunya (tidak dapat data basi lagi).
 * - Jika Google menolak (429/5xx) atau jatah per menit habis, hasil terakhir yang baik
 *   (≤ `staleLimitMs`) dipakai, jadi halaman tetap terbuka dan akun tidak terkena blokir.
 * - Penulisan hanya menyentuh cache tab yang ditulis. `writeRanges` dan `clearRanges` yang berhasil
 *   menambal baris yang tersimpan (tanpa baca ulang), `appendRows` dan penulisan yang gagal membuang tab itu.
 * - Pembacaan tanpa `ReadOptions` (login, keputusan sebelum menulis) selalu segar.
 */
export class CachingTransport implements SheetsTransport {
  private readonly inflight = new Map<string, Flight>();
  private readonly remembered = new Map<string, Remembered>();
  private readonly epochs = new Map<string, number>();
  private queue: Queued[] = [];
  private upstream: number[] = [];
  private readonly readsPerMinute: number;
  private readonly staleLimitMs: number;
  private readonly now: () => number;
  private readonly background?: (task: Promise<unknown>) => void;
  private readonly onStale?: () => void;

  constructor(
    private readonly inner: SheetsTransport,
    options: CachingOptions = {},
  ) {
    this.readsPerMinute = options.readsPerMinute ?? 40;
    this.staleLimitMs = options.staleLimitMs ?? 10 * 60_000;
    this.now = options.now ?? Date.now;
    this.background = options.background;
    this.onStale = options.onStale;
  }

  /** Pembacaan nyata ke Google dalam 60 detik terakhir (untuk uji). */
  get recentUpstreamReads(): number {
    this.prune();
    return this.upstream.length;
  }

  async readRange(range: string, options?: ReadOptions): Promise<CellValue[][]> {
    const kept = options ? this.remembered.get(range) : undefined;
    if (!options || !kept) return served(await this.share(range), this.now(), options);

    const age = this.now() - kept.at;
    if (age < options.cacheMs) return served(kept.rows, kept.at, options);
    if (this.overBudget() && age < this.staleLimitMs) return served(kept.rows, kept.at, options);

    if (options.staleMs !== undefined && age < options.staleMs && !this.inflight.has(range)) {
      this.refreshInBackground(range);
      return served(kept.rows, kept.at, options);
    }

    try {
      return served(await this.share(range), this.now(), options);
    } catch (error) {
      if (this.now() - kept.at < this.staleLimitMs) return served(kept.rows, kept.at, options);
      throw error;
    }
  }

  writeRanges(updates: readonly RangeUpdate[]): Promise<void> {
    const tabs = new Set(updates.map((u) => tabOf(u.range)));
    return this.writing(tabs, () => this.inner.writeRanges(updates), () => this.patch(tabs, updates, "write"));
  }

  appendRows(tab: string, values: readonly CellValue[][]): Promise<void> {
    const tabs = new Set([tab]);
    return this.writing(tabs, () => this.inner.appendRows(tab, values), () => this.drop(tabs));
  }

  clearRanges(ranges: readonly string[]): Promise<void> {
    const tabs = new Set(ranges.map(tabOf));
    const blanks = ranges.map((range) => ({ range, values: [] as CellValue[][] }));
    return this.writing(tabs, () => this.inner.clearRanges(ranges), () => this.patch(tabs, blanks, "clear"));
  }

  private refreshInBackground(range: string): void {
    this.onStale?.();
    // Galat penyegaran latar tidak menjadi galat tak tertangani: cache lama tetap melayani.
    const task = this.share(range).then(
      () => undefined,
      () => undefined,
    );
    this.background?.(task);
  }

  private share(range: string): Promise<CellValue[][]> {
    const shared = this.inflight.get(range);
    if (shared) return shared.promise;

    const tab = tabOf(range);
    const epoch = this.epochOf(tab);
    const started: Promise<CellValue[][]> = new Promise<CellValue[][]>((resolve, reject) => {
      this.queue.push({ range, resolve, reject });
    })
      .then((rows) => {
        // Hasil yang mulai sebelum sebuah penulisan ke tab ini tidak boleh disimpan sesudahnya.
        if (epoch === this.epochOf(tab)) this.remembered.set(range, { at: this.now(), rows });
        return rows;
      })
      .finally(() => {
        if (this.inflight.get(range)?.promise === started) this.inflight.delete(range);
      });
    this.inflight.set(range, { tab, promise: started });
    if (this.queue.length === 1) setImmediate(() => this.flush());
    return started;
  }

  /** Mengirim semua baca yang menumpuk dalam satu tick sebagai satu permintaan. */
  private flush(): void {
    const batch = this.queue;
    this.queue = [];
    if (batch.length === 0) return;
    const ranges = batch.map((q) => q.range);

    let read: Promise<CellValue[][][]>;
    if (batch.length > 1 && this.inner.readRanges) {
      this.upstream.push(this.now());
      read = this.inner.readRanges(ranges);
    } else {
      for (let i = 0; i < batch.length; i++) this.upstream.push(this.now());
      read = Promise.all(ranges.map((range) => this.inner.readRange(range)));
    }
    read.then(
      (results) => batch.forEach((q, i) => q.resolve(results[i] ?? [])),
      (error: unknown) => batch.forEach((q) => q.reject(error)),
    );
  }

  private prune(): void {
    const cutoff = this.now() - 60_000;
    this.upstream = this.upstream.filter((t) => t > cutoff);
  }

  private overBudget(): boolean {
    this.prune();
    return this.upstream.length >= this.readsPerMinute;
  }

  private epochOf(tab: string): number {
    return this.epochs.get(tab) ?? 0;
  }

  /** Pembacaan yang sedang berjalan untuk tab itu tidak lagi dibagi dan hasilnya tidak akan disimpan. */
  private touch(tabs: ReadonlySet<string>): void {
    for (const tab of tabs) this.epochs.set(tab, this.epochOf(tab) + 1);
    for (const [range, flight] of this.inflight) if (tabs.has(flight.tab)) this.inflight.delete(range);
  }

  private drop(tabs: ReadonlySet<string>): void {
    for (const range of this.remembered.keys()) if (tabs.has(tabOf(range))) this.remembered.delete(range);
  }

  private async writing<T>(tabs: ReadonlySet<string>, write: () => Promise<T>, onSuccess: () => void): Promise<T> {
    try {
      const result = await write();
      onSuccess();
      return result;
    } catch (error) {
      this.drop(tabs);
      throw error;
    } finally {
      this.touch(tabs);
    }
  }

  /**
   * Menerapkan tulisan yang berhasil ke baris yang tersimpan, dengan aturan yang sama seperti sheet:
   * sel kosong di ujung baris dipangkas dan baris kosong di akhir dibuang. Range yang tidak bisa
   * diuraikan dibuang saja.
   */
  private patch(tabs: ReadonlySet<string>, updates: readonly RangeUpdate[], mode: "write" | "clear"): void {
    for (const [range, kept] of this.remembered) {
      if (!tabs.has(tabOf(range))) continue;
      let window: ReturnType<typeof parseRange>;
      try {
        window = parseRange(range);
      } catch {
        this.remembered.delete(range);
        continue;
      }
      const touched = new Set<number>();
      for (const update of updates) {
        if (tabOf(update.range) !== window.tab) continue;
        let target: ReturnType<typeof parseRange>;
        try {
          target = parseRange(update.range);
        } catch {
          this.remembered.delete(range);
          break;
        }
        if (mode === "write") applyWrite(kept.rows, window, target, update.values, touched);
        else applyClear(kept.rows, window, target, touched);
      }
      if (this.remembered.get(range) !== kept) continue;
      for (const index of touched) trimRow(kept.rows[index]);
      while (kept.rows.length > 0 && kept.rows[kept.rows.length - 1]!.length === 0) kept.rows.pop();
    }
  }
}

type Parsed = ReturnType<typeof parseRange>;

function applyWrite(rows: CellValue[][], window: Parsed, target: Parsed, values: CellValue[][], touched: Set<number>): void {
  values.forEach((line, dy) => {
    const row = target.startRow + dy;
    if (row < window.startRow || row > window.endRow) return;
    const index = row - window.startRow;
    line.forEach((value, dx) => {
      const col = target.startCol + dx;
      if (col < window.startCol || col > window.endCol) return;
      while (rows.length <= index) rows.push([]);
      const cells = rows[index]!;
      const at = col - window.startCol;
      while (cells.length <= at) cells.push("");
      cells[at] = value;
      touched.add(index);
    });
  });
}

function applyClear(rows: CellValue[][], window: Parsed, target: Parsed, touched: Set<number>): void {
  const firstRow = Math.max(target.startRow, window.startRow);
  const lastRow = Math.min(target.endRow, window.endRow, window.startRow + rows.length - 1);
  for (let row = firstRow; row <= lastRow; row++) {
    const index = row - window.startRow;
    const cells = rows[index]!;
    const firstCol = Math.max(target.startCol, window.startCol);
    const lastCol = Math.min(target.endCol, window.endCol, window.startCol + cells.length - 1);
    for (let col = firstCol; col <= lastCol; col++) cells[col - window.startCol] = "";
    touched.add(index);
  }
}

function trimRow(cells: CellValue[] | undefined): void {
  while (cells && cells.length > 0 && cells[cells.length - 1] === "") cells.pop();
}

const copy = (rows: CellValue[][]): CellValue[][] => rows.map((row) => [...row]);

function served(rows: CellValue[][], readAt: number, options: ReadOptions | undefined): CellValue[][] {
  options?.onServed?.(readAt);
  return copy(rows);
}
