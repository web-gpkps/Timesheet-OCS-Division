import "server-only";

import pptxgen from "pptxgenjs";
import type { ReportModel, ReportTable, Tone } from "@/app/rekap/model";
import { assetPptx } from "./assets";

/**
 * Berkas PowerPoint (.pptx) sungguhan, 16:9, meniru template perusahaan ("Ini Template.pptx"):
 * sampul bergambar maskot, slide isi putih berlogo Gapura/InJourney/Garuda dengan garis pemisah dan logo
 * di kaki halaman, lalu slide penutup "Thank You".
 */

const GREEN = "06694B";
const TITLE = "165C2D"; // warna judul pada template
const BODY = "333333";
const LINE = "B5D2C3";
const FONT = "Arial";
const ROWS_PER_SLIDE = 10;
const TONE_FILL: Record<Tone, string | undefined> = { "": undefined, miss: "F6DCD5", short: "FBEBB4", off: "ECEEED" };

function chunk<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out.length ? out : [[]];
}

type Pres = InstanceType<typeof pptxgen>;
type Slide = ReturnType<Pres["addSlide"]>;

function frame(pres: Pres, slide: Slide, title: string, subtitle: string, page: number, total: number): void {
  slide.background = { color: "FFFFFF" };
  slide.addImage({ data: assetPptx("dekor.jpg"), x: 10.442, y: 5.874, w: 2.891, h: 1.626 });
  slide.addImage({ data: assetPptx("logo.png"), x: 0.437, y: 0.357, w: 1.192, h: 0.643 });
  slide.addShape(pres.ShapeType.line, { x: 2.06, y: 0.45, w: 0, h: 0.66, line: { color: TITLE, width: 1.1 } });
  slide.addText(title, {
    x: 2.16, y: 0.34, w: 7.3, h: 0.5, margin: 0, fontFace: FONT, bold: true, color: TITLE, valign: "middle", fit: "shrink",
    fontSize: title.length > 34 ? 22 : 28,
  });
  slide.addText(subtitle, { x: 2.16, y: 0.86, w: 7.3, h: 0.3, margin: 0, fontFace: FONT, fontSize: 13, color: BODY, valign: "top", fit: "shrink" });
  slide.addImage({ data: assetPptx("injourney.png"), x: 9.578, y: 0.517, w: 1.035, h: 0.272 });
  slide.addImage({ data: assetPptx("garuda.png"), x: 10.717, y: 0.259, w: 2.179, h: 0.643 });
  slide.addShape(pres.ShapeType.line, { x: 0, y: 6.94, w: 11.66, h: 0, line: { color: TITLE, width: 1.1 } });
  slide.addImage({ data: assetPptx("footer.png"), x: 5.095, y: 6.892, w: 3.305, h: 0.477 });
  slide.addText(`${page} / ${total}`, { x: 0.44, y: 7.02, w: 1.6, h: 0.3, margin: 0, fontFace: FONT, fontSize: 10, color: BODY });
}

const clip = (text: string, limit: number | undefined): string => (limit && text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text);

function tableSlide(
  pres: Pres,
  slide: Slide,
  t: ReportTable,
  rows: string[][],
  tones: Tone[][] | undefined,
  hrefs: (string[] | undefined)[][] | undefined,
  last: boolean,
): void {
  const cols = t.head.length;
  const width = 12.33;
  const first = cols > 9 ? 2.4 : cols > 6 ? 2.6 : 3.4;
  const rest = (width - first) / (cols - 1);
  const colW = t.weights ? t.weights.map((w) => (w / t.weights!.reduce((a, b) => a + b, 0)) * width) : [first, ...Array(cols - 1).fill(rest)];
  const size = t.textLimit ? (cols > 9 ? 8 : 9) : cols > 9 ? 9 : cols > 6 ? 11 : 12;
  const head = t.head.map((c, i) => ({
    text: c,
    options: { bold: true, color: "FFFFFF", fill: { color: GREEN }, align: i === 0 ? "left" : t.align[i] === "l" ? "left" : "center", fontFace: FONT, fontSize: size, valign: "middle" },
  }));
  const body = rows.map((row, ri) => {
    // Baris keterangan kosong (satu kalimat, kolom lain kosong) direntangkan selebar tabel.
    if (t.hrefs && row.length > 1 && row.slice(1).every((c) => c === "")) {
      return [{ text: row[0]!, options: { colspan: cols, fontFace: FONT, fontSize: size, color: BODY, valign: "middle", fill: { color: "FFFFFF" } } }];
    }
    return row.map((c, ci) => {
      const tone = TONE_FILL[tones?.[ri]?.[ci] ?? ""];
      const total = t.boldLast && last && ri === rows.length - 1;
      const links = hrefs?.[ri]?.[ci];
      const text = links?.length
        ? links.flatMap((url, i) => [
            ...(i > 0 ? [{ text: "  ", options: {} }] : []),
            { text: `Bukti ${i + 1}`, options: { hyperlink: { url }, color: "0B63CE", underline: { style: "sng" } } },
          ])
        : clip(c, t.textLimit);
      return {
        text,
        options: {
          fontFace: FONT,
          fontSize: size,
          color: BODY,
          bold: !!total,
          align: t.align[ci] === "r" ? "right" : t.align[ci] === "c" ? "center" : "left",
          valign: "middle",
          fill: tone ? { color: tone } : total ? { color: "D5EFE2" } : { color: "FFFFFF" },
        },
      };
    });
  });
  slide.addTable([head, ...body] as never, {
    x: 0.5, y: 1.5, w: width, colW, rowH: 0.36,
    border: { type: "solid", pt: 0.5, color: LINE }, margin: [0.03, 0.08, 0.03, 0.08],
  });
}

export async function toPptx(model: ReportModel): Promise<Buffer> {
  const pres = new pptxgen();
  pres.layout = "LAYOUT_WIDE"; // 13,33 x 7,5 inci, sama dengan template
  pres.title = model.title;
  pres.author = "Timesheet OCS";
  pres.company = "PT Gapura Angkasa";

  const parts = model.tables.map((t) => ({
    t,
    rows: chunk(t.rows, t.perSlide ?? ROWS_PER_SLIDE),
    tones: t.tones ? chunk(t.tones, t.perSlide ?? ROWS_PER_SLIDE) : undefined,
    hrefs: t.hrefs ? chunk(t.hrefs, t.perSlide ?? ROWS_PER_SLIDE) : undefined,
  }));
  const tableSlides = parts.reduce((n, p) => n + p.rows.length, 0);
  const total = 1 + (model.kpis.length ? 1 : 0) + tableSlides + 1;
  let page = 1;

  // Sampul
  const cover = pres.addSlide();
  cover.background = { color: "FFFFFF" };
  cover.addImage({ data: assetPptx("sampul.jpg"), x: 0, y: 0, w: 13.333, h: 7.5 });
  cover.addImage({ data: assetPptx("bilah.png"), x: 0, y: 0, w: 5.644, h: 1.033 });
  cover.addImage({ data: assetPptx("logo-putih.png"), x: 0.35, y: 0.2, w: 1.49, h: 0.8 });
  cover.addImage({ data: assetPptx("logo-kanan-sampul.png"), x: 8.833, y: 0.117, w: 4.324, h: 0.8 });
  cover.addText("UNIT CUSTOMER SERVICE – OCS", { x: 0.48, y: 2.9, w: 6.4, h: 0.4, margin: 0, fontFace: FONT, fontSize: 14, bold: true, color: "FFFFFF", shadow: { type: "outer", blur: 4, offset: 1, angle: 45, color: "000000", opacity: 0.45 } });
  cover.addText(model.title, { x: 0.48, y: 3.35, w: 6.4, h: 1.7, margin: 0, fontFace: FONT, fontSize: 28, bold: true, color: "FFFFFF", valign: "top", fit: "shrink", shadow: { type: "outer", blur: 4, offset: 1, angle: 45, color: "000000", opacity: 0.45 } });
  cover.addText(model.generated.replace(/^Dicetak /, ""), { x: 0.48, y: 5.2, w: 6.4, h: 0.3, margin: 0, fontFace: FONT, fontSize: 12, bold: true, color: "FFFFFF", shadow: { type: "outer", blur: 4, offset: 1, angle: 45, color: "000000", opacity: 0.45 } });
  cover.addImage({ data: assetPptx("footer-sampul.png"), x: 0.494, y: 6.761, w: 4.287, h: 0.483 });

  // Ringkasan angka utama
  if (model.kpis.length) {
    page += 1;
    const s = pres.addSlide();
    frame(pres, s, "Ringkasan", model.title, page, total);
    const gap = 0.2;
    const w = (12.33 - gap * (model.kpis.length - 1)) / model.kpis.length;
    model.kpis.forEach((k, i) => {
      const x = 0.5 + i * (w + gap);
      s.addShape(pres.ShapeType.rect, { x, y: 1.9, w, h: 2.4, fill: { color: k.warn ? "FBEBB4" : "D5EFE2" }, line: { color: k.warn ? "FBEBB4" : "D5EFE2" } });
      s.addShape(pres.ShapeType.rect, { x, y: 1.9, w: 0.08, h: 2.4, fill: { color: k.warn ? "F5B700" : GREEN }, line: { color: k.warn ? "F5B700" : GREEN } });
      s.addText(k.n, { x: x + 0.2, y: 2.1, w: w - 0.3, h: 0.9, margin: 0, fontFace: FONT, fontSize: 34, bold: true, color: k.warn ? "B83A22" : TITLE, valign: "middle", fit: "shrink" });
      s.addText(k.l, { x: x + 0.2, y: 3.05, w: w - 0.3, h: 1.1, margin: 0, fontFace: FONT, fontSize: 12, color: BODY, valign: "top", fit: "shrink" });
    });
    s.addText(model.subtitle, { x: 0.5, y: 4.7, w: 9.3, h: 0.6, margin: 0, fontFace: FONT, fontSize: 12, color: BODY, valign: "top" });
  }

  // Tabel
  for (const { t, rows, tones, hrefs } of parts) {
    rows.forEach((chunkRows, i) => {
      page += 1;
      const s = pres.addSlide();
      const title = rows.length > 1 ? `${t.title} (${i + 1}/${rows.length})` : t.title;
      frame(pres, s, title, t.note ?? model.title, page, total);
      tableSlide(pres, s, t, chunkRows, tones?.[i], hrefs?.[i], i === rows.length - 1);
    });
  }

  // Penutup
  const end = pres.addSlide();
  end.background = { color: "FFFFFF" };
  end.addImage({ data: assetPptx("terima-kasih.jpg"), x: 0, y: 0, w: 13.333, h: 7.5 });

  const out = (await pres.write({ outputType: "nodebuffer" })) as Buffer;
  return Buffer.from(out);
}
