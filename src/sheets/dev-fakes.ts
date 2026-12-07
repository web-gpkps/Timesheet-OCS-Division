import type { CellValue, RangeUpdate, SheetsTransport } from "./transport";

/**
 * Alat ukur lokal, hanya untuk transport memory (yang sudah dilarang di Vercel). Tanpa env ini, mode offline
 * berjalan seperti biasa tanpa cache dan tanpa jeda.
 *
 * - `SHEETS_FAKE_LATENCY_MS=350`: setiap baca menunggu 350 ms dan setiap tulis 500 ms (meniru Google), melewati
 *   `CachingTransport` seperti produksi, dan setiap panggilan upstream dicatat sebagai `[sheets] ...`.
 * - `SHEETS_FAKE_ROWS=2500`: Input Harian diisi sebanyak itu baris tiruan (±1 tahun tim 4 orang).
 */
export const fakeLatencyMs = (): number => Math.max(0, Number(process.env.SHEETS_FAKE_LATENCY_MS) || 0);
export const fakeRowCount = (): number => Math.max(0, Math.floor(Number(process.env.SHEETS_FAKE_ROWS) || 0));

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class LatencyTransport implements SheetsTransport {
  constructor(
    private readonly inner: SheetsTransport & { readRanges(ranges: readonly string[]): Promise<CellValue[][][]> },
    private readonly readMs: number,
    private readonly writeMs: number,
  ) {}

  async readRange(range: string): Promise<CellValue[][]> {
    const started = Date.now();
    await sleep(this.readMs);
    const rows = await this.inner.readRange(range);
    console.log(`[sheets] READ ${Date.now() - started}ms ${range} rows=${rows.length}`);
    return rows;
  }

  async readRanges(ranges: readonly string[]): Promise<CellValue[][][]> {
    const started = Date.now();
    await sleep(this.readMs);
    const result = await this.inner.readRanges(ranges);
    console.log(`[sheets] BATCH ${Date.now() - started}ms ranges=${ranges.length} ${ranges.join(" | ")}`);
    return result;
  }

  async writeRanges(updates: readonly RangeUpdate[]): Promise<void> {
    await sleep(this.writeMs);
    console.log(`[sheets] WRITE ${updates.map((u) => u.range).join(" | ")}`);
    await this.inner.writeRanges(updates);
  }

  async appendRows(tab: string, values: readonly CellValue[][]): Promise<void> {
    await sleep(this.writeMs);
    console.log(`[sheets] APPEND ${tab}`);
    await this.inner.appendRows(tab, values);
  }

  async clearRanges(ranges: readonly string[]): Promise<void> {
    await sleep(this.writeMs);
    console.log(`[sheets] CLEAR ${ranges.join(" | ")}`);
    await this.inner.clearRanges(ranges);
  }
}

/** Baris Input Harian tiruan: selesai semua, tersebar mundur dari kemarin, dengan empat nama contoh. */
export function fakeInputRows(count: number, names: readonly string[]): CellValue[][] {
  const activities = ["Rapat koordinasi", "Analisis keluhan pelanggan", "Penyusunan laporan"];
  const today = Math.floor((Date.now() + 7 * 3600_000) / 86_400_000) + 25569;
  const rows: CellValue[][] = [];
  for (let i = 0; i < count; i++) {
    const day = today - 1 - Math.floor(i / 10);
    const slot = i % 10;
    rows.push([
      day, names[i % names.length]!, activities[i % activities.length]!,
      `Pekerjaan uji performa nomor ${i}`, (7 + slot) / 24, (7.75 + slot) / 24, 0.75, "Selesai",
      "", "", "", "", "", "", "", `p${i}`, "", "", "", "", "timer",
    ]);
  }
  return rows.reverse();
}
