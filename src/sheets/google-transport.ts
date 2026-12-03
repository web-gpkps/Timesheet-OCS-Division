import { auth, sheets, type sheets_v4 } from "@googleapis/sheets";
import {
  type CellValue,
  type RangeUpdate,
  type SheetsTransport,
} from "./transport";

export interface GoogleTransportConfig {
  spreadsheetId: string;
  clientEmail: string;
  privateKey: string;
}

const cells = (values: unknown[][] | null | undefined): CellValue[][] =>
  (values ?? []).map((row) =>
    row.map((cell) =>
      typeof cell === "number" ? cell : cell === null || cell === undefined ? "" : String(cell),
    ),
  );

/**
 * The real spreadsheet.
 *
 * Reads use `UNFORMATTED_VALUE` + `SERIAL_NUMBER`, so a date cell arrives as 46391
 * and a time as 0.354166… no matter what locale the spreadsheet is set to. (The IAP
 * tracker stores dates as text; this sheet's formulas — SUMIFS on date, `MONTH(A5)` —
 * need real date cells, so text is not an option here.)
 *
 * Writes use `RAW`: numbers stay numbers, and text such as `=SUM(...)` is never
 * evaluated as a formula, so nothing a user types can inject one.
 */
export class GoogleSheetsTransport implements SheetsTransport {
  private readonly api: sheets_v4.Sheets;
  private readonly spreadsheetId: string;

  constructor(config: GoogleTransportConfig) {
    this.spreadsheetId = config.spreadsheetId;
    const credentials = new auth.GoogleAuth({
      credentials: { client_email: config.clientEmail, private_key: config.privateKey },
      scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    });
    this.api = sheets({ version: "v4", auth: credentials });
  }

  async readRange(range: string): Promise<CellValue[][]> {
    const response = await this.api.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range,
      valueRenderOption: "UNFORMATTED_VALUE",
      dateTimeRenderOption: "SERIAL_NUMBER",
    });
    return cells(response.data.values);
  }

  /** Satu permintaan untuk semua range: Google menjawab `valueRanges` dengan urutan yang sama seperti `ranges`. */
  async readRanges(ranges: readonly string[]): Promise<CellValue[][][]> {
    if (ranges.length === 0) return [];
    const response = await this.api.spreadsheets.values.batchGet({
      spreadsheetId: this.spreadsheetId,
      ranges: [...ranges],
      valueRenderOption: "UNFORMATTED_VALUE",
      dateTimeRenderOption: "SERIAL_NUMBER",
    });
    const valueRanges = response.data.valueRanges ?? [];
    // Range yang tidak dijawab tidak boleh dibaca sebagai "kosong": keputusan menulis (baris kosong pertama) bergantung padanya.
    if (valueRanges.length !== ranges.length) throw new Error("batchGet: jumlah range tidak cocok");
    return ranges.map((_, index) => cells(valueRanges[index]?.values));
  }

  async writeRanges(updates: readonly RangeUpdate[]): Promise<void> {
    if (updates.length === 0) return;
    await this.api.spreadsheets.values.batchUpdate({
      spreadsheetId: this.spreadsheetId,
      requestBody: {
        valueInputOption: "RAW",
        data: updates.map((u) => ({ range: u.range, values: u.values })),
      },
    });
  }

  async appendRows(tab: string, values: readonly CellValue[][]): Promise<void> {
    if (values.length === 0) return;
    await this.api.spreadsheets.values.append({
      spreadsheetId: this.spreadsheetId,
      range: `'${tab}'!A1`,
      valueInputOption: "RAW",
      insertDataOption: "INSERT_ROWS",
      requestBody: { values: values.map((row) => [...row]) },
    });
  }

  async clearRanges(ranges: readonly string[]): Promise<void> {
    if (ranges.length === 0) return;
    await this.api.spreadsheets.values.batchClear({
      spreadsheetId: this.spreadsheetId,
      requestBody: { ranges: [...ranges] },
    });
  }

  /** Script-only: create tabs, set formats and validation. Not part of the app surface. */
  get raw(): { api: sheets_v4.Sheets; spreadsheetId: string } {
    return { api: this.api, spreadsheetId: this.spreadsheetId };
  }
}
