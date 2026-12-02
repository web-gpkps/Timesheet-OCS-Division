import type { CellValue, RangeUpdate, ReadOptions, SheetsTransport } from "./transport";

/** Pembacaan ke Google yang sedang berjalan dibagi; hasil terakhir yang baik disimpan sebagai cadangan. */
interface Remembered {
  at: number;
  rows: CellValue[][];
}

export interface CachingOptions {
  /** Maksimum pembacaan nyata ke Google per menit sebelum cadangan dipakai (batas Google ±60). */
  readsPerMinute?: number;
  /** Cadangan lebih tua dari ini tidak dipakai lagi. */
  staleLimitMs?: number;
  now?: () => number;
}

/**
 * Pelindung kuota Google Sheets (±60 pembacaan/menit per service account).
 *
 * - Pembacaan yang sedang berjalan untuk range yang sama dibagi (10 tab = 1 request).
 * - Pembacaan yang meminta `cacheMs` memakai hasil yang masih segar tanpa ke Google.
 * - Jika Google menolak (429/5xx) atau jatah per menit habis, hasil terakhir yang baik
 *   (≤ `staleLimitMs`) dipakai, jadi halaman tetap terbuka dan akun tidak terkena blokir.
 * - Setiap penulisan membuang semuanya, jadi baca-setelah-tulis selalu data baru.
 * - Pembacaan tanpa `ReadOptions` (login, keputusan sebelum menulis) selalu segar.
 */
export class CachingTransport implements SheetsTransport {
  private readonly inflight = new Map<string, Promise<CellValue[][]>>();
  private readonly remembered = new Map<string, Remembered>();
  private upstream: number[] = [];
  private epoch = 0;
  private readonly readsPerMinute: number;
  private readonly staleLimitMs: number;
  private readonly now: () => number;

  constructor(
    private readonly inner: SheetsTransport,
    options: CachingOptions = {},
  ) {
    this.readsPerMinute = options.readsPerMinute ?? 40;
    this.staleLimitMs = options.staleLimitMs ?? 10 * 60_000;
    this.now = options.now ?? Date.now;
  }

  /** Pembacaan nyata ke Google dalam 60 detik terakhir (untuk uji). */
  get recentUpstreamReads(): number {
    this.prune();
    return this.upstream.length;
  }

  async readRange(range: string, options?: ReadOptions): Promise<CellValue[][]> {
    const eligible = options !== undefined;
    const kept = this.remembered.get(range);
    if (eligible && kept && this.now() - kept.at < (options.cacheMs ?? 0)) return copy(kept.rows);

    if (eligible && kept && this.overBudget() && this.now() - kept.at < this.staleLimitMs) {
      return copy(kept.rows);
    }

    try {
      return copy(await this.share(range));
    } catch (error) {
      if (eligible && kept && this.now() - kept.at < this.staleLimitMs) return copy(kept.rows);
      throw error;
    }
  }

  writeRanges(updates: readonly RangeUpdate[]): Promise<void> {
    return this.invalidating(() => this.inner.writeRanges(updates));
  }

  appendRows(tab: string, values: readonly CellValue[][]): Promise<void> {
    return this.invalidating(() => this.inner.appendRows(tab, values));
  }

  clearRanges(ranges: readonly string[]): Promise<void> {
    return this.invalidating(() => this.inner.clearRanges(ranges));
  }

  private share(range: string): Promise<CellValue[][]> {
    let shared = this.inflight.get(range);
    if (!shared) {
      const epoch = this.epoch;
      this.upstream.push(this.now());
      const started: Promise<CellValue[][]> = this.inner
        .readRange(range)
        .then((rows) => {
          // Hasil yang mulai sebelum sebuah penulisan tidak boleh disimpan sesudahnya.
          if (epoch === this.epoch) this.remembered.set(range, { at: this.now(), rows });
          return rows;
        })
        .finally(() => {
          if (this.inflight.get(range) === started) this.inflight.delete(range);
        });
      this.inflight.set(range, started);
      shared = started;
    }
    return shared;
  }

  private prune(): void {
    const cutoff = this.now() - 60_000;
    this.upstream = this.upstream.filter((t) => t > cutoff);
  }

  private overBudget(): boolean {
    this.prune();
    return this.upstream.length >= this.readsPerMinute;
  }

  private async invalidating<T>(write: () => Promise<T>): Promise<T> {
    this.invalidate();
    try {
      return await write();
    } finally {
      this.invalidate();
    }
  }

  private invalidate(): void {
    this.epoch++;
    this.inflight.clear();
    this.remembered.clear();
  }
}

const copy = (rows: CellValue[][]): CellValue[][] => rows.map((row) => [...row]);
