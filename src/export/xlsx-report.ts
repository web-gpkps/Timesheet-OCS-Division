import "server-only";

import ExcelJS from "exceljs";
import type { ReportModel, ReportTable, Tone } from "@/app/rekap/model";
import { FONT, GREEN, GREY, INK, LINE, MUTED, TEXT, WASH, ZEBRA, banner, box, solid, thin } from "./xlsx";

/**
 * Berkas Excel (.xlsx) untuk laporan Rekap (Harian/Mingguan/Bulanan/Tahunan), dari `ReportModel` yang sama
 * dengan Word/PDF/PPT: lembar "Ringkasan" (kop berlogo, kartu angka, daftar isi bertautan) lalu satu lembar per tabel.
 * Teks angka ("2,5", "2:15:30", "85%") diubah menjadi nilai asli Excel supaya bisa dijumlah dan diurutkan.
 */

const TONE_FILL: Record<Tone, string | undefined> = { "": undefined, miss: "FFF6DCD5", short: "FFFBEBB4", off: GREY };

/** "2,5" / "1.234,5" -> 2.5 / 1234.5 (format Indonesia). */
const NUM = /^-?\d{1,3}(\.\d{3})*(,\d+)?$|^-?\d+(,\d+)?$/;
const HMS = /^(\d+):(\d{2}):(\d{2})$/;
const CLOCK = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const PCT = /^-?\d+(,\d+)?%$/;

interface Typed {
  value: ExcelJS.CellValue;
  fmt?: string;
}

function typed(text: string, align: "l" | "r" | "c"): Typed {
  if (align === "l" || text === "") return { value: text === "" ? null : text };
  const t = text.trim();
  const hms = HMS.exec(t);
  if (hms) return { value: (Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3])) / 86_400, fmt: "[h]:mm:ss" };
  const clock = CLOCK.exec(t);
  if (clock) return { value: (Number(clock[1]) * 3600 + Number(clock[2]) * 60) / 86_400, fmt: "hh:mm" };
  if (PCT.test(t)) return { value: Number(t.slice(0, -1).replace(",", ".")) / 100, fmt: "0.0%" };
  if (NUM.test(t)) {
    const n = Number(t.replace(/\./g, "").replace(",", "."));
    const dec = t.includes(",") ? t.split(",")[1]!.length : 0;
    return { value: n, fmt: dec ? `#,##0.${"0".repeat(Math.max(2, dec))}` : "#,##0" };
  }
  return { value: text };
}

/** Nama lembar: maks 31 huruf, tanpa karakter terlarang, unik. */
function sheetName(title: string, used: Set<string>): string {
  let base = title.replace(/[\\/?*[\]:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 28) || "Tabel";
  let name = base;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 28)} ${i}`;
  used.add(name.toLowerCase());
  return name;
}

function widths(t: ReportTable): number[] {
  const cols = t.head.length;
  if (t.weights) {
    const sum = t.weights.reduce((a, b) => a + b, 0);
    const total = Math.min(150, Math.max(70, cols * 14));
    return t.weights.map((w) => Math.max(7, Math.round((w / sum) * total)));
  }
  return t.head.map((head, ci) => {
    const longest = Math.max(head.length * 0.9, ...t.rows.map((r) => (r[ci] ?? "").length));
    return Math.min(48, Math.max(9, Math.ceil(longest) + 3));
  });
}

const isNote = (t: ReportTable, row: string[]): boolean => !!t.hrefs && row.length > 1 && row.slice(1).every((c) => c === "");

export async function toXlsxReport(model: ReportModel): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Timesheet OCS";
  wb.company = "PT Gapura Angkasa";
  wb.title = model.title;
  wb.created = new Date();

  const generated = model.generated.replace(/^Dicetak /, "Diunduh ");
  const used = new Set<string>(["ringkasan"]);
  const names = model.tables.map((t) => sheetName(t.title, used));

  // ---------------------------------------------------------------- Ringkasan
  const sm = wb.addWorksheet("Ringkasan", { properties: { tabColor: { argb: GREEN } }, views: [{ showGridLines: false }] });
  const PER_ROW = 4;
  const COLS = PER_ROW * 2;
  for (let c = 1; c <= COLS; c++) sm.getColumn(c).width = 13;
  banner(wb, sm, model.title, "Timesheet OCS · Customer Service Division · PT Gapura Angkasa", generated, COLS, 3);
  sm.getRow(5).height = Math.max(20, Math.ceil(model.subtitle.length / 95) * 14.5 + 6);
  sm.mergeCells(5, 1, 5, COLS);
  const sub = sm.getCell(5, 1);
  sub.value = model.subtitle;
  sub.font = { name: FONT, size: 10, italic: true, color: { argb: MUTED } };
  sub.alignment = { vertical: "middle", horizontal: "left", wrapText: true, indent: 1 };

  let r = 7;
  for (let i = 0; i < model.kpis.length; i += PER_ROW) {
    const group = model.kpis.slice(i, i + PER_ROW);
    sm.getRow(r).height = 40;
    sm.getRow(r + 1).height = 34;
    group.forEach((k, gi) => {
      const from = gi * 2 + 1;
      const to = from + 1;
      sm.mergeCells(r, from, r, to);
      sm.mergeCells(r + 1, from, r + 1, to);
      const accent = k.warn ? "FFF5B700" : "FF0B8A5F";
      const fill = solid(k.warn ? "FFFBEBB4" : WASH);
      const val = sm.getCell(r, from);
      const t = typed(k.n, "r");
      val.value = t.value;
      if (t.fmt) val.numFmt = t.fmt;
      val.font = { name: FONT, size: 22, bold: true, color: { argb: k.warn ? "FFB83A22" : GREEN } };
      val.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
      const lab = sm.getCell(r + 1, from);
      lab.value = k.l;
      lab.font = { name: FONT, size: 10, color: { argb: MUTED } };
      lab.alignment = { vertical: "top", horizontal: "left", wrapText: true, indent: 1 };
      for (let c = from; c <= to; c++) {
        sm.getCell(r, c).fill = fill;
        sm.getCell(r + 1, c).fill = fill;
        sm.getCell(r, c).border = { top: { style: "thick", color: { argb: accent } }, left: c === from ? { style: "thick", color: { argb: "FFFFFFFF" } } : undefined, right: c === to ? { style: "thick", color: { argb: "FFFFFFFF" } } : undefined };
        sm.getCell(r + 1, c).border = { left: c === from ? { style: "thick", color: { argb: "FFFFFFFF" } } : undefined, right: c === to ? { style: "thick", color: { argb: "FFFFFFFF" } } : undefined };
      }
    });
    r += 3;
  }

  if (model.tables.length) {
    r += 1;
    sm.getRow(r).height = 26;
    sm.mergeCells(r, 1, r, COLS);
    const h = sm.getCell(r, 1);
    h.value = "Isi laporan";
    h.font = { name: FONT, size: 12, bold: true, color: { argb: "FFFFFFFF" } };
    h.fill = solid(GREEN);
    h.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    model.tables.forEach((t, i) => {
      const rr = r + 1 + i;
      sm.getRow(rr).height = 22;
      sm.mergeCells(rr, 1, rr, COLS);
      const c = sm.getCell(rr, 1);
      c.value = { text: `${i + 1}.  ${t.title}${t.note ? `  —  ${t.note}` : ""}`, hyperlink: `#'${names[i]!.replace(/'/g, "''")}'!A1` };
      c.font = { name: FONT, size: 10.5, underline: true, color: { argb: "FF0B63CE" } };
      c.alignment = { vertical: "middle", horizontal: "left", indent: 1, wrapText: true };
      for (let k = 1; k <= COLS; k++) {
        const cell = sm.getCell(rr, k);
        cell.fill = solid(i % 2 === 1 ? ZEBRA : "FFFFFFFF");
        cell.border = { bottom: thin(LINE) };
      }
    });
  }
  sm.pageSetup = { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 }, horizontalCentered: true };
  sm.headerFooter.oddFooter = "&L&8Timesheet OCS · PT Gapura Angkasa&C&8Halaman &P dari &N&R&8&D";

  // ---------------------------------------------------------------- Satu lembar per tabel
  const HEAD = 7; // baris judul kolom
  model.tables.forEach((t, ti) => {
    const cols = t.head.length;
    const ws = wb.addWorksheet(names[ti]!, {
      properties: { tabColor: { argb: "FF0B8A5F" } },
      views: [{ showGridLines: false, state: "frozen", ySplit: HEAD, activeCell: `A${HEAD + 1}` }],
    });
    const w = widths(t);
    w.forEach((x, i) => (ws.getColumn(i + 1).width = x));
    // Logo menutupi dua kolom pertama; pastikan cukup lebar.
    if ((w[0] ?? 0) + (w[1] ?? 0) < 20) ws.getColumn(1).width = Math.max(w[0] ?? 0, 20 - (w[1] ?? 0));
    banner(wb, ws, t.title, "Timesheet OCS · Customer Service Division · PT Gapura Angkasa", `${model.title} · ${generated}`, Math.max(cols, 4), 3);
    ws.getRow(5).height = 18;
    ws.mergeCells(5, 1, 5, Math.max(cols, 4));
    const note = ws.getCell(5, 1);
    note.value = t.note ?? model.subtitle;
    note.font = { name: FONT, size: 9.5, italic: true, color: { argb: MUTED } };
    note.alignment = { vertical: "middle", horizontal: "left", indent: 1, wrapText: true };
    ws.getRow(6).height = 6;

    const head = ws.getRow(HEAD);
    head.height = 32;
    t.head.forEach((text, i) => {
      const cell = head.getCell(i + 1);
      cell.value = text;
      cell.font = { name: FONT, size: 10.5, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = solid(GREEN);
      cell.border = box(GREEN);
      const left = i === 0 || t.align[i] === "l";
      cell.alignment = { vertical: "middle", horizontal: left ? "left" : "center", wrapText: true, indent: left ? 1 : 0 };
    });

    t.rows.forEach((row, ri) => {
      const rowNo = HEAD + 1 + ri;
      const xr = ws.getRow(rowNo);
      const isTotal = !!t.boldLast && ri === t.rows.length - 1;
      const base = isTotal ? WASH : ri % 2 === 1 ? ZEBRA : "FFFFFFFF";
      let lines = 1;

      if (isNote(t, row)) {
        ws.mergeCells(rowNo, 1, rowNo, cols);
        const cell = xr.getCell(1);
        cell.value = row[0];
        cell.font = { name: FONT, size: 10, italic: true, color: { argb: MUTED } };
        cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true, indent: 1 };
        for (let c = 1; c <= cols; c++) {
          xr.getCell(c).fill = solid("FFFFFFFF");
          xr.getCell(c).border = box(LINE);
        }
        xr.height = Math.max(20, Math.ceil((row[0]?.length ?? 0) / (w.reduce((a, b) => a + b, 0) - 4)) * 14.5 + 6);
        return;
      }

      row.forEach((text, ci) => {
        const cell = xr.getCell(ci + 1);
        const align = ci === 0 ? "l" : (t.align[ci] ?? "l");
        const links = t.hrefs?.[ri]?.[ci]?.filter((u) => /^https?:\/\//i.test(u));
        const tone = TONE_FILL[t.tones?.[ri]?.[ci] ?? ""];
        if (links?.length) {
          cell.value = { text: links.length > 1 ? `Bukti 1 (+${links.length - 1})` : "Bukti 1", hyperlink: links[0]! };
          if (links.length > 1) cell.note = { texts: [{ text: links.map((u, i) => `Bukti ${i + 1}: ${u}`).join("\n") }] };
          cell.font = { name: FONT, size: 10.5, underline: true, color: { argb: "FF0B63CE" } };
        } else {
          const v = typed(text, align);
          cell.value = v.value;
          if (v.fmt) cell.numFmt = v.fmt;
          cell.font = { name: FONT, size: 10.5, bold: isTotal, color: { argb: isTotal ? INK : TEXT } };
          if (align === "l") lines = Math.max(lines, Math.ceil(text.length / Math.max(6, (w[ci] ?? 10) - 3)));
        }
        cell.fill = solid(tone ?? base);
        cell.border = isTotal ? { top: { style: "medium", color: { argb: GREEN } }, bottom: thin(GREEN), left: thin(LINE), right: thin(LINE) } : box(LINE);
        cell.alignment = {
          vertical: "middle",
          horizontal: align === "r" ? "right" : align === "c" ? "center" : "left",
          wrapText: align === "l",
          indent: align === "l" ? 1 : 0,
        };
      });
      xr.height = Math.max(isTotal ? 24 : 21, lines * 14.5 + 6);
    });

    const last = HEAD + Math.max(1, t.rows.length);
    ws.autoFilter = { from: { row: HEAD, column: 1 }, to: { row: last, column: cols } };
    ws.pageSetup = {
      paperSize: 9, orientation: cols > 6 ? "landscape" : "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.25, footer: 0.3 },
      printTitlesRow: `${HEAD}:${HEAD}`, horizontalCentered: true,
    };
    ws.headerFooter.oddFooter = "&L&8Timesheet OCS · PT Gapura Angkasa&C&8Halaman &P dari &N&R&8&D";
  });

  return Buffer.from(await wb.xlsx.writeBuffer());
}
