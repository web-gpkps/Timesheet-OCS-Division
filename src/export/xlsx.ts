import "server-only";

import ExcelJS from "exceljs";
import type { EntryView } from "@/domain/types";
import { clockOf, dateOf, latestProgress } from "@/domain/progress";
import { formatClock, formatDateLong, formatDateShort } from "@/lib/time";
import { asset } from "./assets";

/**
 * Berkas Excel (.xlsx) sungguhan untuk Riwayat: kop berlogo Gapura, tabel berfilter dengan baris judul beku,
 * warna status, tautan bukti yang bisa diklik, total berumus, lembar Ringkasan per pegawai, dan pengaturan cetak A4.
 * Tanggal dan jam ditulis sebagai nilai asli Excel (bukan teks) supaya bisa diurutkan dan dihitung.
 */

export const GREEN = "FF06694B";
export const INK = "FF165C2D";
export const WASH = "FFD5EFE2";
export const ZEBRA = "FFF5FAF7";
export const LINE = "FFB5D2C3";
export const MUTED = "FF4F675D";
export const TEXT = "FF15302A";
export const GREY = "FFECEEED";
export const FONT = "Calibri";

const STATUS_STYLE: Record<string, { fill: string; font: string }> = {
  Selesai: { fill: "FFD5EFE2", font: "FF06694B" },
  Proses: { fill: "FFDCEBFB", font: "FF1F5FA8" },
  Tertunda: { fill: "FFFBEBB4", font: "FF8A5A00" },
};

export interface HistoryWorkbookInput {
  rows: readonly EntryView[];
  /** Nama pegawai, berurutan seperti di Database; dipakai untuk lembar Ringkasan. */
  people: readonly string[];
  /** Rentang dalam kata, mis. "Desember 2026" atau "7 Des 2026 – 13 Des 2026". */
  periodLabel: string;
  person: string;
  status: string;
  /** Waktu unduh dalam WIB. */
  now: { date: string; secs: number };
}

export const solid = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
export const thin = (argb: string): Partial<ExcelJS.Border> => ({ style: "thin", color: { argb } });
export const box = (argb: string): Partial<ExcelJS.Borders> => ({ top: thin(argb), left: thin(argb), bottom: thin(argb), right: thin(argb) });

const isWeb = (u: string): boolean => /^https?:\/\//i.test(u);

/** Kolom Riwayat, berurutan A..P. */
const COLS = [
  { key: "no", head: "No", width: 5, align: "center" },
  { key: "date", head: "Tanggal", width: 13, align: "center" },
  { key: "day", head: "Hari", width: 9, align: "center" },
  { key: "name", head: "Nama", width: 22, align: "left" },
  { key: "activity", head: "Kegiatan", width: 34, align: "left" },
  { key: "desc", head: "Uraian", width: 46, align: "left" },
  { key: "start", head: "Mulai", width: 9, align: "center" },
  { key: "end", head: "Selesai", width: 9, align: "center" },
  { key: "hours", head: "Durasi (jam)", width: 12, align: "right" },
  { key: "hms", head: "Durasi (j:m:d)", width: 13, align: "right" },
  { key: "status", head: "Status", width: 11, align: "center" },
  { key: "kind", head: "Jenis", width: 15, align: "center" },
  { key: "link", head: "Bukti", width: 15, align: "center" },
  { key: "note", head: "Catatan", width: 34, align: "left" },
  { key: "pct", head: "Progress terakhir", width: 11, align: "center" },
  { key: "detail", head: "Detail Progress", width: 56, align: "left" },
] as const;

/** Satu baris per update progress: jam, persen, isi. Tanggal ikut hanya bila beda dari tanggal pekerjaan. */
function progressLines(e: EntryView): string[] {
  return e.progress.map((u) => `${dateOf(u.at) !== e.date ? `${formatDateShort(dateOf(u.at))} ` : ""}${clockOf(u.at)} · ${u.pct}% · ${u.text}${u.links.length ? ` · evidence: ${u.links.join(" ")}` : ""}`);
}

const HEAD_ROW = 5;
const FIRST = HEAD_ROW + 1;

export function banner(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, title: string, line2: string, line3: string, lastCol: number, titleCol: number): void {
  const logo = wb.addImage({ buffer: asset("logo.png") as unknown as ExcelJS.Buffer, extension: "png" });
  ws.addImage(logo, { tl: { col: 0.15, row: 0.15 }, ext: { width: 122, height: 66 } });
  for (let r = 1; r <= 3; r++) ws.getRow(r).height = 24;
  const put = (r: number, value: string, font: Partial<ExcelJS.Font>) => {
    ws.mergeCells(r, titleCol, r, lastCol);
    const c = ws.getCell(r, titleCol);
    c.value = value;
    c.font = { name: FONT, ...font };
    c.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  };
  put(1, title, { size: 20, bold: true, color: { argb: GREEN } });
  put(2, line2, { size: 10.5, color: { argb: MUTED } });
  put(3, line3, { size: 10, color: { argb: MUTED } });
  ws.getRow(4).height = 5;
  for (let c = 1; c <= lastCol; c++) ws.getCell(4, c).fill = solid(GREEN);
}

export async function toXlsx(input: HistoryWorkbookInput): Promise<Buffer> {
  const { rows, periodLabel: periode, person, status, now } = input;
  const generated = `${formatDateShort(now.date)} ${formatClock(now.secs)} WIB`;

  const wb = new ExcelJS.Workbook();
  wb.creator = "Timesheet OCS";
  wb.company = "PT Gapura Angkasa";
  wb.title = `Riwayat Pekerjaan ${periode}`;
  wb.created = new Date();

  // ---------------------------------------------------------------- Lembar Riwayat
  const ws = wb.addWorksheet("Riwayat", {
    properties: { tabColor: { argb: GREEN } },
    views: [{ showGridLines: false, state: "frozen", ySplit: HEAD_ROW, activeCell: `A${FIRST}` }],
  });
  COLS.forEach((c, i) => (ws.getColumn(i + 1).width = c.width));
  banner(
    wb, ws, "Riwayat Pekerjaan",
    "Timesheet OCS · Customer Service Division · PT Gapura Angkasa",
    `Periode ${periode} · Nama: ${person || "Semua"} · Status: ${status || "Semua"} · Diunduh ${generated}`,
    COLS.length, 3,
  );

  const head = ws.getRow(HEAD_ROW);
  head.height = 30;
  COLS.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.head;
    cell.font = { name: FONT, size: 10.5, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = solid(GREEN);
    cell.border = box(GREEN);
    cell.alignment = { vertical: "middle", horizontal: c.align === "left" ? "left" : "center", wrapText: true, indent: c.align === "left" ? 1 : 0 };
  });

  rows.forEach((e, idx) => {
    const r = FIRST + idx;
    const row = ws.getRow(r);
    const off = e.kind === "Tidak bekerja";
    const base = off ? GREY : idx % 2 === 1 ? ZEBRA : "FFFFFFFF";
    const [y, m, d] = e.date.split("-").map(Number);

    const values: Record<(typeof COLS)[number]["key"], ExcelJS.CellValue> = {
      no: idx + 1,
      date: new Date(Date.UTC(y!, m! - 1, d!)),
      day: formatDateLong(e.date).split(",")[0] ?? "",
      name: e.name,
      activity: e.activity,
      desc: e.description,
      start: e.startSecs === null ? null : e.startSecs / 86_400,
      end: e.endSecs === null ? null : e.endSecs / 86_400,
      hours: e.hours,
      hms: e.hours === null ? null : e.hours / 24,
      status: e.status,
      kind: e.kind,
      link: null,
      note: e.note,
      pct: latestProgress(e.progress) === null ? null : (e.status === "Selesai" ? 100 : latestProgress(e.progress)!.pct) / 100,
      detail: progressLines(e).join("\n") || null,
    };
    const web = e.links.filter(isWeb);
    if (web.length) values.link = { text: web.length > 1 ? `Bukti 1 (+${web.length - 1})` : "Bukti 1", hyperlink: web[0]! };

    COLS.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      cell.value = values[c.key] ?? null;
      cell.fill = solid(base);
      cell.border = box(LINE);
      cell.font = { name: FONT, size: 10.5, color: { argb: off ? "FF6B7A73" : TEXT } };
      cell.alignment = {
        vertical: "middle",
        horizontal: c.align,
        wrapText: c.key === "activity" || c.key === "desc" || c.key === "note" || c.key === "name" || c.key === "detail",
        indent: c.align === "left" ? 1 : 0,
      };
    });
    row.getCell(2).numFmt = "dd mmm yyyy";
    row.getCell(7).numFmt = "hh:mm";
    row.getCell(8).numFmt = "hh:mm";
    row.getCell(9).numFmt = "0.00";
    row.getCell(10).numFmt = "[h]:mm:ss";
    row.getCell(15).numFmt = "0%";

    const st = STATUS_STYLE[e.status];
    if (st) {
      const cell = row.getCell(11);
      cell.fill = solid(st.fill);
      cell.font = { name: FONT, size: 10.5, bold: true, color: { argb: st.font } };
    }
    if (e.kind === "Di luar rencana") row.getCell(12).font = { name: FONT, size: 10.5, bold: true, color: { argb: "FFB35A00" } };
    if (web.length) {
      const link = row.getCell(13);
      link.font = { name: FONT, size: 10.5, underline: true, color: { argb: "FF0B63CE" } };
      if (web.length > 1) link.note = { texts: [{ text: web.map((u, i) => `Bukti ${i + 1}: ${u}`).join("\n") }] };
    }
    // Tinggi baris diperkirakan dari panjang teks (Excel tidak selalu menyesuaikan sendiri untuk teks yang dibungkus).
    const lines = COLS.reduce((max, c) => {
      if (c.key !== "activity" && c.key !== "desc" && c.key !== "note" && c.key !== "name" && c.key !== "detail") return max;
      const text = String(values[c.key] ?? "");
      const wrapped = text.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / (c.width - 3))), 0);
      return Math.max(max, wrapped);
    }, 1);
    row.height = Math.max(21, lines * 14.5 + 6);
    // Pekerjaan yang timernya masih berjalan belum punya jam selesai.
    if (e.running) {
      row.getCell(9).value = "berjalan";
      row.getCell(10).value = "berjalan";
    }
  });

  const last = Math.max(FIRST, FIRST + rows.length - 1);
  const rng = (col: string) => `${col}$${FIRST}:${col}$${last}`;
  const workHours = rows.filter((e) => e.hours !== null && e.kind !== "Tidak bekerja").reduce((s, e) => s + e.hours!, 0);

  const total = ws.getRow(last + 1);
  total.height = 24;
  COLS.forEach((_, i) => {
    const cell = total.getCell(i + 1);
    cell.fill = solid(WASH);
    cell.border = { top: { style: "medium", color: { argb: GREEN } }, bottom: thin(GREEN), left: thin(LINE), right: thin(LINE) };
    cell.font = { name: FONT, size: 11, bold: true, color: { argb: INK } };
    cell.alignment = { vertical: "middle", horizontal: "right" };
  });
  ws.mergeCells(last + 1, 1, last + 1, 8);
  total.getCell(1).value = "Total jam kerja (tidak termasuk “Tidak bekerja”)";
  total.getCell(1).alignment = { vertical: "middle", horizontal: "right", indent: 1 };
  total.getCell(9).value = { formula: `SUMIFS(${rng("I")},${rng("L")},"<>Tidak bekerja")`, result: workHours };
  total.getCell(9).numFmt = "0.00";
  total.getCell(10).value = { formula: `SUMIFS(${rng("J")},${rng("L")},"<>Tidak bekerja")`, result: workHours / 24 };
  total.getCell(10).numFmt = "[h]:mm:ss";

  ws.autoFilter = { from: { row: HEAD_ROW, column: 1 }, to: { row: last, column: COLS.length } };
  ws.pageSetup = {
    paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.25, footer: 0.3 },
    printTitlesRow: `${HEAD_ROW}:${HEAD_ROW}`, horizontalCentered: true,
  };
  ws.headerFooter.oddFooter = "&L&8Timesheet OCS · PT Gapura Angkasa&C&8Halaman &P dari &N&R&8&D";

  // ---------------------------------------------------------------- Lembar Ringkasan
  const sm = wb.addWorksheet("Ringkasan", {
    properties: { tabColor: { argb: "FF0B8A5F" } },
    views: [{ showGridLines: false }],
  });
  const SCOLS = [
    { head: "Nama", width: 28, align: "left" },
    { head: "Pekerjaan", width: 13, align: "center" },
    { head: "Jam kerja (desimal)", width: 17, align: "right" },
    { head: "Jam kerja (j:m:d)", width: 17, align: "right" },
    { head: "Selesai", width: 11, align: "center" },
    { head: "Proses", width: 11, align: "center" },
    { head: "Tertunda", width: 11, align: "center" },
  ] as const;
  SCOLS.forEach((c, i) => (sm.getColumn(i + 1).width = c.width));
  banner(
    wb, sm, "Ringkasan per Pegawai",
    "Timesheet OCS · Customer Service Division · PT Gapura Angkasa",
    `Periode ${periode} · Diunduh ${generated}`,
    SCOLS.length, 2,
  );

  const present = new Set(rows.map((e) => e.name));
  const names = [...input.people.filter((n) => present.has(n)), ...[...present].filter((n) => !input.people.includes(n))];
  const count = (pred: (e: EntryView) => boolean) => rows.filter(pred).length;

  // Kartu angka utama
  const tiles: { label: string; from: number; to: number; formula: string; result: number; fmt?: string; warn?: boolean }[] = [
    { label: "Jam kerja tercatat", from: 1, to: 1, formula: `SUMIFS(Riwayat!${rng("I")},Riwayat!${rng("L")},"<>Tidak bekerja")`, result: workHours, fmt: "0.00" },
    { label: "Pekerjaan", from: 2, to: 3, formula: `COUNTA(Riwayat!${rng("D")})`, result: rows.length },
    { label: "Selesai", from: 4, to: 5, formula: `COUNTIF(Riwayat!${rng("K")},"Selesai")`, result: count((e) => e.status === "Selesai") },
    { label: "Tertunda", from: 6, to: 7, formula: `COUNTIF(Riwayat!${rng("K")},"Tertunda")`, result: count((e) => e.status === "Tertunda"), warn: true },
  ];
  const T = 6;
  sm.getRow(T).height = 18;
  sm.getRow(T + 1).height = 38;
  for (const t of tiles) {
    const warn = t.warn && t.result > 0;
    const fill = solid(warn ? "FFFBEBB4" : WASH);
    const accent = warn ? "FFF5B700" : "FF0B8A5F";
    if (t.to > t.from) { sm.mergeCells(T, t.from, T, t.to); sm.mergeCells(T + 1, t.from, T + 1, t.to); }
    const lab = sm.getCell(T, t.from);
    lab.value = t.label;
    lab.font = { name: FONT, size: 10, color: { argb: MUTED } };
    const val = sm.getCell(T + 1, t.from);
    val.value = { formula: t.formula, result: t.result };
    if (t.fmt) val.numFmt = t.fmt;
    val.font = { name: FONT, size: 22, bold: true, color: { argb: warn ? "FFB83A22" : GREEN } };
    for (let c = t.from; c <= t.to; c++) {
      for (const r of [T, T + 1]) {
        const cell = sm.getCell(r, c);
        cell.fill = fill;
        cell.border = { top: r === T ? { style: "thick", color: { argb: accent } } : undefined, left: c === t.from ? { style: "thick", color: { argb: "FFFFFFFF" } } : undefined, right: c === t.to ? { style: "thick", color: { argb: "FFFFFFFF" } } : undefined };
      }
    }
    lab.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    val.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  }

  const SH = T + 3;
  sm.getRow(SH).height = 28;
  SCOLS.forEach((c, i) => {
    const cell = sm.getRow(SH).getCell(i + 1);
    cell.value = c.head;
    cell.font = { name: FONT, size: 10.5, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = solid(GREEN);
    cell.border = box(GREEN);
    cell.alignment = { vertical: "middle", horizontal: c.align === "left" ? "left" : "center", wrapText: true, indent: c.align === "left" ? 1 : 0 };
  });

  names.forEach((n, idx) => {
    const r = SH + 1 + idx;
    const row = sm.getRow(r);
    row.height = 22;
    const mine = rows.filter((e) => e.name === n);
    const hours = mine.filter((e) => e.hours !== null && e.kind !== "Tidak bekerja").reduce((s, e) => s + e.hours!, 0);
    const key = `Riwayat!${rng("D")},$A${r}`;
    const vals: ExcelJS.CellValue[] = [
      n,
      { formula: `COUNTIF(${key})`, result: mine.length },
      { formula: `SUMIFS(Riwayat!${rng("I")},${key},Riwayat!${rng("L")},"<>Tidak bekerja")`, result: hours },
      { formula: `SUMIFS(Riwayat!${rng("J")},${key},Riwayat!${rng("L")},"<>Tidak bekerja")`, result: hours / 24 },
      { formula: `COUNTIFS(${key},Riwayat!${rng("K")},"Selesai")`, result: mine.filter((e) => e.status === "Selesai").length },
      { formula: `COUNTIFS(${key},Riwayat!${rng("K")},"Proses")`, result: mine.filter((e) => e.status === "Proses").length },
      { formula: `COUNTIFS(${key},Riwayat!${rng("K")},"Tertunda")`, result: mine.filter((e) => e.status === "Tertunda").length },
    ];
    SCOLS.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      cell.value = vals[i]!;
      cell.fill = solid(idx % 2 === 1 ? ZEBRA : "FFFFFFFF");
      cell.border = box(LINE);
      cell.font = { name: FONT, size: 10.5, color: { argb: TEXT } };
      cell.alignment = { vertical: "middle", horizontal: c.align, indent: c.align === "left" ? 1 : 0 };
    });
    row.getCell(3).numFmt = "0.00";
    row.getCell(4).numFmt = "[h]:mm:ss";
  });

  const sFirst = SH + 1;
  const sLast = SH + Math.max(1, names.length);
  const st = sm.getRow(sLast + 1);
  st.height = 24;
  const sum = (col: string) => `SUM(${col}${sFirst}:${col}${sLast})`;
  const totals: ExcelJS.CellValue[] = [
    "Total",
    { formula: sum("B"), result: rows.length },
    { formula: sum("C"), result: workHours },
    { formula: sum("D"), result: workHours / 24 },
    { formula: sum("E"), result: count((e) => e.status === "Selesai") },
    { formula: sum("F"), result: count((e) => e.status === "Proses") },
    { formula: sum("G"), result: count((e) => e.status === "Tertunda") },
  ];
  SCOLS.forEach((c, i) => {
    const cell = st.getCell(i + 1);
    cell.value = totals[i]!;
    cell.fill = solid(WASH);
    cell.border = { top: { style: "medium", color: { argb: GREEN } }, bottom: thin(GREEN), left: thin(LINE), right: thin(LINE) };
    cell.font = { name: FONT, size: 11, bold: true, color: { argb: INK } };
    cell.alignment = { vertical: "middle", horizontal: c.align, indent: c.align === "left" ? 1 : 0 };
  });
  st.getCell(3).numFmt = "0.00";
  st.getCell(4).numFmt = "[h]:mm:ss";

  sm.getCell(sLast + 3, 1).value = "Jam kerja tidak menghitung baris berjenis “Tidak bekerja”. Angka pada lembar ini ikut berubah bila isi lembar Riwayat diubah.";
  sm.getCell(sLast + 3, 1).font = { name: FONT, size: 9, italic: true, color: { argb: MUTED } };
  sm.pageSetup = {
    paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0,
    margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 }, horizontalCentered: true,
  };
  sm.headerFooter.oddFooter = "&L&8Timesheet OCS · PT Gapura Angkasa&C&8Halaman &P dari &N&R&8&D";

  return Buffer.from(await wb.xlsx.writeBuffer());
}
