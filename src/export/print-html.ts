import "server-only";

import type { ReportModel, ReportTable } from "@/app/rekap/model";
import { assetDataUri } from "./assets";

const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const ALIGN = { l: "left", r: "right", c: "center" } as const;

function colgroup(t: ReportTable): string {
  if (!t.weights) return "";
  const sum = t.weights.reduce((a, b) => a + b, 0);
  return `<colgroup>${t.weights.map((w) => `<col style="width:${((w / sum) * 100).toFixed(1)}%">`).join("")}</colgroup>`;
}

function table(t: ReportTable): string {
  const head = t.head.map((c, i) => `<th style="text-align:${ALIGN[t.align[i] ?? "l"]}">${esc(c)}</th>`).join("");
  const body = t.rows
    .map((row, ri) => {
      const total = t.boldLast && ri === t.rows.length - 1 ? "total" : "";
      // Baris keterangan kosong (satu kalimat, kolom lain kosong) direntangkan selebar tabel.
      if (t.hrefs && row.length > 1 && row.slice(1).every((c) => c === "")) {
        return `<tr><td colspan="${row.length}">${esc(row[0]!)}</td></tr>`;
      }
      const cells = row
        .map((c, ci) => {
          const links = t.hrefs?.[ri]?.[ci];
          const inner = links?.length ? links.map((u, i) => `<a href="${esc(u)}">Bukti ${i + 1}</a>`).join(" ") : esc(c);
          return `<td class="${t.tones?.[ri]?.[ci] ?? ""}" style="text-align:${ALIGN[t.align[ci] ?? "l"]}">${inner}</td>`;
        })
        .join("");
      return `<tr class="${total}">${cells}</tr>`;
    })
    .join("");
  return `<section><h2>${esc(t.title)}</h2>${t.note ? `<p class="note">${esc(t.note)}</p>` : ""}<table class="${t.head.length > 9 ? "dense" : t.head.length > 6 ? "mid" : ""}${t.weights ? " fixed" : ""}">${colgroup(t)}<thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></section>`;
}

/**
 * Halaman cetak A4 potret berlogo Gapura. Dibuka di tab baru dan langsung memanggil dialog cetak browser
 * (pilih "Simpan sebagai PDF"), sama seperti ekspor PDF di IAP.
 */
export function toPrintHtml(model: ReportModel): string {
  const kpis = model.kpis.length
    ? `<div class="kpis">${model.kpis
        .map((k) => `<div class="kpi${k.warn ? " warn" : ""}"><div class="n">${esc(k.n)}</div><div class="l">${esc(k.l)}</div></div>`)
        .join("")}</div>`
    : "";
  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(model.filename)}</title>
<style>
@page { size: A4 portrait; margin: 12mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 10pt; color: #15302a; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
header { display: flex; align-items: center; justify-content: space-between; padding-bottom: 8px; border-bottom: 3px solid #06694b; margin-bottom: 14px; }
header img { height: 42px; }
header .unit { text-align: right; font-size: 9pt; color: #4f675d; line-height: 1.35; }
h1 { margin: 0 0 4px; font-size: 19pt; color: #06694b; }
h2 { margin: 16px 0 4px; font-size: 12.5pt; color: #07644a; break-after: avoid; }
p { margin: 0 0 8px; }
.note { color: #4f675d; font-size: 8.5pt; }
.kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(30mm, 1fr)); gap: 8px; margin: 12px 0 6px; }
.kpi { padding: 8px 10px; background: #d5efe2; border-left: 4px solid #0b8a5f; break-inside: avoid; }
.kpi.warn { background: #fbebb4; border-left-color: #f5b700; }
.kpi .n { font-size: 15pt; font-weight: bold; color: #06694b; line-height: 1.1; }
.kpi.warn .n { color: #b83a22; }
.kpi .l { font-size: 8pt; color: #4f675d; margin-top: 2px; }
table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
thead { display: table-header-group; }
th { background: #06694b; color: #fff; padding: 5px 7px; font-size: 9pt; border: 1px solid #06694b; }
td { padding: 4px 7px; border: 1px solid #b5d2c3; font-size: 9pt; }
tr { break-inside: avoid; }
td a { color: #0b63ce; }
table.fixed { table-layout: fixed; }
td { word-break: break-word; }
table.mid th, table.mid td { font-size: 8pt; padding: 4px 5px; }
table.dense th, table.dense td { font-size: 6.5pt; padding: 3px 2px; }
tr.total td { font-weight: bold; background: #d5efe2; }
td.miss { background: #f6dcd5; }
td.short { background: #fbebb4; }
td.off { background: #eceeed; }
.foot { margin-top: 12px; font-size: 8pt; color: #4f675d; }
</style>
</head>
<body>
<header>
  <img src="${assetDataUri("logo.png")}" alt="Gapura Airport Services">
  <div class="unit"><b>Customer Service Division (OCS)</b><br>PT Gapura Angkasa</div>
</header>
<h1>${esc(model.title)}</h1>
<p class="note">${esc(model.subtitle)}</p>
${kpis}
${model.tables.map(table).join("\n")}
<p class="foot">${esc(model.generated)} · Timesheet OCS</p>
<script>window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 250); });</script>
</body>
</html>`;
}
