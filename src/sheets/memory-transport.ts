import {
  parseRange,
  type CellValue,
  type RangeUpdate,
  type SheetsTransport,
} from "./transport";

/**
 * In-memory stand-in for the spreadsheet: local UI work, tests, and any run where no
 * Google credentials exist. Behaves like the real thing where it matters — trailing
 * blanks trimmed, `appendRows` lands after the last populated row — so a flow that
 * works here is not relying on something the sheet would not do.
 */
export class MemorySheetsTransport implements SheetsTransport {
  private tabs = new Map<string, CellValue[][]>();

  constructor(initial: Record<string, CellValue[][]> = {}) {
    this.reset(initial);
  }

  reset(initial: Record<string, CellValue[][]>): void {
    this.tabs = new Map(
      Object.entries(initial).map(([tab, rows]) => [tab, rows.map((row) => [...row])]),
    );
  }

  snapshot(tab: string): CellValue[][] {
    return (this.tabs.get(tab) ?? []).map((row) => [...row]);
  }

  private grid(tab: string): CellValue[][] {
    let grid = this.tabs.get(tab);
    if (!grid) {
      grid = [];
      this.tabs.set(tab, grid);
    }
    return grid;
  }

  async readRange(range: string): Promise<CellValue[][]> {
    const r = parseRange(range);
    const grid = this.grid(r.tab);
    const out: CellValue[][] = [];
    const lastRow = Math.min(r.endRow, grid.length);
    for (let row = r.startRow; row <= lastRow; row++) {
      const source = grid[row - 1] ?? [];
      const cells: CellValue[] = [];
      const lastCol = Math.min(r.endCol, Math.max(source.length, r.startCol));
      for (let col = r.startCol; col <= lastCol; col++) cells.push(source[col - 1] ?? "");
      while (cells.length > 0 && cells[cells.length - 1] === "") cells.pop();
      out.push(cells);
    }
    while (out.length > 0 && out[out.length - 1]!.length === 0) out.pop();
    return out;
  }

  async readRanges(ranges: readonly string[]): Promise<CellValue[][][]> {
    return Promise.all(ranges.map((range) => this.readRange(range)));
  }

  async writeRanges(updates: readonly RangeUpdate[]): Promise<void> {
    for (const update of updates) {
      const r = parseRange(update.range);
      const grid = this.grid(r.tab);
      update.values.forEach((values, dy) => {
        const rowIndex = r.startRow - 1 + dy;
        while (grid.length <= rowIndex) grid.push([]);
        const row = grid[rowIndex]!;
        values.forEach((value, dx) => {
          const colIndex = r.startCol - 1 + dx;
          while (row.length <= colIndex) row.push("");
          row[colIndex] = value;
        });
      });
    }
  }

  async appendRows(tab: string, values: readonly CellValue[][]): Promise<void> {
    const grid = this.grid(tab);
    let last = grid.length;
    while (last > 0 && grid[last - 1]!.every((c) => c === "")) last--;
    grid.length = last;
    for (const row of values) grid.push([...row]);
  }

  async clearRanges(ranges: readonly string[]): Promise<void> {
    for (const range of ranges) {
      const r = parseRange(range);
      const grid = this.grid(r.tab);
      for (let row = r.startRow; row <= Math.min(r.endRow, grid.length); row++) {
        const cells = grid[row - 1];
        if (!cells) continue;
        for (let col = r.startCol; col <= Math.min(r.endCol, cells.length); col++) {
          cells[col - 1] = "";
        }
      }
    }
  }
}
