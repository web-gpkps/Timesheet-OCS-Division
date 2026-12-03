/** A cell as the app sees it: text, or a number (dates and times arrive as serials). */
export type CellValue = string | number;

export interface RangeUpdate {
  /** A1 notation including the tab, e.g. `Input Harian!A7:F7`. */
  range: string;
  values: CellValue[][];
}

/**
 * Everything the application is allowed to do to the spreadsheet. Keeping this
 * surface small lets the same code run against the live sheet or an in-memory fake;
 * the implementation is chosen by environment variable and nothing above knows which.
 */
/** Hanya untuk pembacaan penampil halaman. Tanpa opsi, pembacaan selalu segar (login, sebelum menulis). */
export interface ReadOptions {
  /** Boleh memakai hasil yang lebih muda dari ini (ms); 0 = selalu baca, tetapi boleh pakai cadangan bila Google gagal. */
  cacheMs: number;
  /**
   * Hasil yang lebih tua dari `cacheMs` tetapi lebih muda dari ini (ms) dikembalikan seketika sambil disegarkan
   * di latar; permintaan berikutnya menunggu penyegaran itu. Tanpa nilai ini, hasil yang melewati `cacheMs` ditunggu.
   */
  staleMs?: number;
  /**
   * Dipanggil sekali per baca dengan waktu pembacaan data yang benar-benar dikembalikan: sekarang bila baru dibaca,
   * umur aslinya bila dari cache atau cadangan. Pemanggil memakainya supaya data cadangan tidak dianggap baru.
   */
  onServed?: (readAt: number) => void;
}

/**
 * Baca untuk tampilan halaman: segar 10 detik; sesudah itu data lama (paling lama 10 menit) dilayani seketika
 * sambil disegarkan di latar. Tulisan lewat aplikasi menambal cache, jadi hasil tulisan sendiri langsung terlihat.
 */
export const PAGE_READ: ReadOptions = { cacheMs: 10_000, staleMs: 10 * 60_000 };

export interface SheetsTransport {
  /**
   * Raw values: dates and times as serial numbers, text as text. Rows come back
   * trimmed of trailing blanks, and trailing blank rows are omitted.
   */
  readRange(range: string, options?: ReadOptions): Promise<CellValue[][]>;
  /** Beberapa range dalam satu panggilan; hasilnya berurutan seperti `ranges`. Opsional: tanpa ini pemanggil membaca satu per satu. */
  readRanges?(ranges: readonly string[]): Promise<CellValue[][][]>;
  /** Write several disjoint ranges in one call, leaving every other cell untouched. */
  writeRanges(updates: readonly RangeUpdate[]): Promise<void>;
  /** Add rows after the last populated row of the table starting at `A1` of `tab`. */
  appendRows(tab: string, values: readonly CellValue[][]): Promise<void>;
  /** Blank the given ranges without removing rows (formula columns stay intact). */
  clearRanges(ranges: readonly string[]): Promise<void>;
}

/** `A` → 1, `AA` → 27. */
export function columnToIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

export function indexToColumn(index: number): string {
  let n = index;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export interface ParsedRange {
  tab: string;
  startCol: number;
  startRow: number;
  /** `Infinity` for open-ended ranges such as `A5:U`. */
  endCol: number;
  endRow: number;
}

/** Parses `Tab!A5:U3004`, `Tab!A:C`, `Tab!A5:U`, `Tab!B7`. Quotes around the tab are optional. */
export function parseRange(range: string): ParsedRange {
  const bang = range.lastIndexOf("!");
  if (bang < 0) throw new Error(`Range tanpa nama tab: ${range}`);
  const tab = range.slice(0, bang).replace(/^'(.*)'$/, "$1");
  const ref = range.slice(bang + 1);
  const [from, to = from] = ref.split(":") as [string, string?];
  const a = /^([A-Za-z]+)(\d*)$/.exec(from);
  const b = /^([A-Za-z]+)(\d*)$/.exec(to);
  if (!a || !b) throw new Error(`Range tidak valid: ${range}`);
  return {
    tab,
    startCol: columnToIndex(a[1]!),
    startRow: a[2] ? Number(a[2]) : 1,
    endCol: columnToIndex(b[1]!),
    endRow: b[2] ? Number(b[2]) : Infinity,
  };
}
