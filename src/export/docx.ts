import "server-only";

import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  Header,
  ImageRun,
  Packer,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from "docx";
import type { ReportModel, ReportTable, Tone } from "@/app/rekap/model";
import { asset } from "./assets";

const GREEN = "06694B";
const GREEN_INK = "07644A";
const MUTED = "4F675D";
const LINE = "B5D2C3";
const WASH = "D5EFE2";
const TONE_FILL: Record<Tone, string | undefined> = { "": undefined, miss: "F6DCD5", short: "FBEBB4", off: "ECEEED" };
const ALIGN = { l: AlignmentType.LEFT, r: AlignmentType.RIGHT, c: AlignmentType.CENTER } as const;
const FONT = "Calibri";

/** Lebar isi halaman A4 potret (11906 twip) dengan margin 1,6 cm di kiri dan kanan, dalam twip (DXA). */
const CONTENT_WIDTH = 10106;

const border = { style: BorderStyle.SINGLE, size: 4, color: LINE } as const;
const borders = { top: border, bottom: border, left: border, right: border };

function colWidths(t: ReportTable): number[] {
  const dense = t.head.length > 9;
  const weights = t.weights ?? t.head.map((_, i) => (i === 0 ? (dense ? 2.6 : t.head.length > 6 ? 2.2 : 2.6) : dense && i === t.head.length - 1 ? 1.8 : 1));
  const total = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => Math.floor((w / total) * CONTENT_WIDTH));
  widths[0]! += CONTENT_WIDTH - widths.reduce((a, b) => a + b, 0);
  return widths;
}

function cell(text: string, width: number, opts: { align: "l" | "r" | "c"; bold?: boolean; color?: string; fill?: string; size?: number; dense?: boolean; hrefs?: string[]; span?: number }): TableCell {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    columnSpan: opts.span,
    borders,
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 50, bottom: 50, left: opts.dense ? 50 : 90, right: opts.dense ? 50 : 90 },
    shading: opts.fill ? { type: ShadingType.CLEAR, color: "auto", fill: opts.fill } : undefined,
    children: [
      new Paragraph({
        alignment: ALIGN[opts.align],
        children: opts.hrefs?.length
          ? opts.hrefs.flatMap((url, i) => [
              ...(i > 0 ? [new TextRun({ text: "  ", size: opts.size ?? 19, font: FONT })] : []),
              new ExternalHyperlink({ link: url, children: [new TextRun({ text: `Bukti ${i + 1}`, color: "0B63CE", underline: {}, size: opts.size ?? 19, font: FONT })] }),
            ])
          : [new TextRun({ text, bold: opts.bold, color: opts.color, size: opts.size ?? 19, font: FONT })],
      }),
    ],
  });
}

function dataTable(t: ReportTable): Table {
  const widths = colWidths(t);
  const dense = t.head.length > 9;
  const small = t.head.length > 9 ? 14 : t.head.length > 6 ? 16 : 19;
  const head = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: t.head.map((c, i) => cell(c, widths[i]!, { align: t.align[i] ?? "l", bold: true, color: "FFFFFF", fill: GREEN, size: small, dense })),
  });
  const rows = t.rows.map((row, ri) => {
    // Baris keterangan kosong (satu kalimat, kolom lain kosong) direntangkan selebar tabel.
    if (t.hrefs && row.length > 1 && row.slice(1).every((c) => c === "")) {
      return new TableRow({ cantSplit: true, children: [cell(row[0]!, CONTENT_WIDTH, { align: "l", size: small, dense, span: row.length })] });
    }
    return new TableRow({
        cantSplit: true,
        children: row.map((c, ci) =>
          cell(c, widths[ci]!, {
            hrefs: t.hrefs?.[ri]?.[ci],
            align: t.align[ci] ?? "l",
            bold: !!t.boldLast && ri === t.rows.length - 1,
            fill: TONE_FILL[t.tones?.[ri]?.[ci] ?? ""],
            size: small,
            dense,
          }),
        ),
      });
  });
  return new Table({ width: { size: CONTENT_WIDTH, type: WidthType.DXA }, columnWidths: widths, rows: [head, ...rows] });
}

function kpiTable(model: ReportModel): Table {
  const w = Math.floor(CONTENT_WIDTH / model.kpis.length);
  return new Table({
    width: { size: w * model.kpis.length, type: WidthType.DXA },
    columnWidths: model.kpis.map(() => w),
    rows: [
      new TableRow({
        cantSplit: true,
        children: model.kpis.map(
          (k) =>
            new TableCell({
              width: { size: w, type: WidthType.DXA },
              borders,
              shading: { type: ShadingType.CLEAR, color: "auto", fill: k.warn ? "FBEBB4" : WASH },
              margins: { top: 100, bottom: 100, left: 120, right: 120 },
              children: [
                new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: k.n, bold: true, size: 32, color: k.warn ? "B83A22" : GREEN, font: FONT })] }),
                new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: k.l, size: 15, color: MUTED, font: FONT })] }),
              ],
            }),
        ),
      }),
    ],
  });
}

/** Berkas Word (.docx) sungguhan: A4 potret, logo Gapura di kepala halaman, tabel berkepala hijau. */
export async function toDocx(model: ReportModel): Promise<Buffer> {
  const logo = new ImageRun({ type: "png", data: asset("logo.png"), transformation: { width: 118, height: 64 } });
  const children: (Paragraph | Table)[] = [
    new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: model.title, bold: true, size: 40, color: GREEN, font: FONT })] }),
    new Paragraph({ spacing: { after: 160 }, children: [new TextRun({ text: model.subtitle, size: 19, color: MUTED, font: FONT })] }),
  ];
  if (model.kpis.length) children.push(kpiTable(model), new Paragraph({ spacing: { after: 120 }, children: [] }));
  for (const t of model.tables) {
    children.push(new Paragraph({ spacing: { before: 200, after: 40 }, keepNext: true, children: [new TextRun({ text: t.title, bold: true, size: 26, color: GREEN_INK, font: FONT })] }));
    if (t.note) children.push(new Paragraph({ spacing: { after: 80 }, keepNext: true, children: [new TextRun({ text: t.note, size: 17, color: MUTED, font: FONT })] }));
    children.push(dataTable(t), new Paragraph({ spacing: { after: 120 }, children: [] }));
  }
  children.push(new Paragraph({ children: [new TextRun({ text: model.generated, size: 17, color: MUTED, font: FONT })] }));

  const doc = new Document({
    creator: "Timesheet OCS",
    title: model.title,
    styles: { default: { document: { run: { font: FONT, size: 20 } } } },
    sections: [
      {
        properties: {
          page: {
            size: { orientation: PageOrientation.PORTRAIT },
            margin: { top: 1000, bottom: 900, left: 900, right: 900, header: 400, footer: 400 },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: GREEN, space: 4 } },
                children: [logo],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({ text: "Customer Service Division (OCS) · PT Gapura Angkasa      Halaman ", size: 16, color: MUTED, font: FONT }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 16, color: MUTED, font: FONT }),
                  new TextRun({ text: " dari ", size: 16, color: MUTED, font: FONT }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16, color: MUTED, font: FONT }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });
  return Packer.toBuffer(doc);
}
