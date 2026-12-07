/**
 * Menambah 3 kolom RINGKASAN JADWAL di tab Kegiatan (H:J), berisi rumus yang membaca tab Jadwal.
 * Kolom A:G (rancangan manager) TIDAK disentuh. Aplikasi membaca/menulis Kegiatan hanya A:G, jadi aman.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/kolom-jadwal-kegiatan.ts          -> HANYA melihat (tidak menulis)
 *   node node_modules/tsx/dist/cli.mjs scripts/kolom-jadwal-kegiatan.ts --tulis  -> menulis header + rumus
 *
 * H "Agenda 2027"      = jumlah agenda di tab Jadwal dengan Kode yang sama
 * I "Agenda terdekat"  = tenggat terdekat (>= hari ini) yang belum Selesai/Batal
 * J "Terlambat"        = jumlah agenda lewat tenggat yang belum Selesai/Batal
 * Menolak menulis bila H:J sudah berisi sesuatu. Aman dijalankan ulang (tidak menimpa).
 */
import { loadEnvConfig } from "@next/env";
import { GoogleSheetsTransport } from "../src/sheets/google-transport";
import { googleCredentials, TAB } from "../src/sheets/config";

loadEnvConfig(process.cwd());

const write = process.argv.includes("--tulis");
const FIRST = 5; // KEGIATAN_FIRST_ROW
const LAST = 73; // KEGIATAN_LAST_ROW
const HEADER_ROW = FIRST - 1;
const HEADERS = ["Agenda 2027", "Agenda terdekat", "Terlambat"];

const J = `'${TAB.jadwal}'`;
const OPEN = `${J}!$K$2:$K,"<>Selesai",${J}!$K$2:$K,"<>Batal"`;
const formulaRow = (r: number): string[] => [
  `=IF($B${r}="","",COUNTIF(${J}!$D$2:$D,$B${r}))`,
  `=IF($B${r}="","",IFERROR(IF(MINIFS(${J}!$C$2:$C,${J}!$D$2:$D,$B${r},${OPEN},${J}!$C$2:$C,">="&TODAY())=0,"",MINIFS(${J}!$C$2:$C,${J}!$D$2:$D,$B${r},${OPEN},${J}!$C$2:$C,">="&TODAY())),""))`,
  `=IF($B${r}="","",COUNTIFS(${J}!$D$2:$D,$B${r},${J}!$C$2:$C,"<"&TODAY(),${OPEN}))`,
];

async function main() {
  const transport = new GoogleSheetsTransport(googleCredentials());
  const { api, spreadsheetId } = transport.raw;
  console.log(write ? "MODE TULIS" : "MODE LIHAT (tambahkan --tulis untuk menulis)");

  const meta = await api.spreadsheets.get({ spreadsheetId, fields: "sheets.properties" });
  const tabs = new Map((meta.data.sheets ?? []).map((s) => [s.properties?.title ?? "", s.properties]));
  const keg = tabs.get(TAB.kegiatan);
  if (!keg) throw new Error(`Tab “${TAB.kegiatan}” tidak ditemukan.`);
  if (!tabs.has(TAB.jadwal)) throw new Error(`Tab “${TAB.jadwal}” belum ada. Jalankan import-jadwal dulu.`);
  const sheetId = keg.sheetId ?? 0;
  const cols = keg.gridProperties?.columnCount ?? 0;
  console.log(`Tab Kegiatan: ${keg.gridProperties?.rowCount} baris x ${cols} kolom.`);

  const head = await transport.readRange(`'${TAB.kegiatan}'!A1:J${FIRST}`);
  console.log("Baris header (A:G) yang terbaca:", JSON.stringify((head[HEADER_ROW - 1] ?? []).slice(0, 7)));

  const existing = await transport.readRange(`'${TAB.kegiatan}'!H${HEADER_ROW}:J${LAST}`);
  const filled = existing.flat().filter((c) => String(c ?? "").trim() !== "");
  if (filled.length) {
    const sama = JSON.stringify((existing[0] ?? []).slice(0, 3)) === JSON.stringify(HEADERS);
    console.log(
      sama
        ? "Kolom H:J sudah berisi ringkasan jadwal (header sama). Tidak ada yang perlu dilakukan."
        : `Kolom H:J SUDAH BERISI ${filled.length} sel lain. Tidak ditimpa, hentikan.`,
    );
    return;
  }
  console.log(`Kolom H:J kosong. Akan menulis header di baris ${HEADER_ROW} dan rumus di baris ${FIRST}-${LAST}.`);
  console.log("Contoh rumus baris 5:", formulaRow(FIRST).join("  |  "));
  if (!write) {
    console.log("\nTidak ada yang ditulis. Jalankan ulang dengan --tulis bila sudah sesuai.");
    return;
  }

  if (cols < 10) {
    await api.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests: [{ appendDimension: { sheetId, dimension: "COLUMNS", length: 10 - cols } }] },
    });
    console.log(`Ditambah ${10 - cols} kolom pada grid.`);
  }

  // Rumus harus USER_ENTERED (transport memakai RAW, yang menyimpan rumus sebagai teks).
  const values: string[][] = [[...HEADERS]];
  for (let r = FIRST; r <= LAST; r++) values.push(formulaRow(r));
  await api.spreadsheets.values.update({
    spreadsheetId,
    range: `'${TAB.kegiatan}'!H${HEADER_ROW}:J${LAST}`,
    valueInputOption: "USER_ENTERED",
    requestBody: { values },
  });

  const colRange = (start: number, end: number, r0: number, r1: number) => ({ sheetId, startRowIndex: r0, endRowIndex: r1, startColumnIndex: start, endColumnIndex: end });
  await api.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        // Salin tampilan header dari kolom E agar serasi dengan rancangan manager.
        { copyPaste: { source: colRange(4, 5, HEADER_ROW - 1, HEADER_ROW), destination: colRange(7, 10, HEADER_ROW - 1, HEADER_ROW), pasteType: "PASTE_FORMAT" } },
        {
          repeatCell: {
            range: colRange(8, 9, FIRST - 1, LAST),
            cell: { userEnteredFormat: { numberFormat: { type: "DATE", pattern: "dd mmm yyyy" }, horizontalAlignment: "CENTER" } },
            fields: "userEnteredFormat(numberFormat,horizontalAlignment)",
          },
        },
        {
          repeatCell: {
            range: { ...colRange(7, 8, FIRST - 1, LAST) },
            cell: { userEnteredFormat: { horizontalAlignment: "CENTER" } },
            fields: "userEnteredFormat.horizontalAlignment",
          },
        },
        {
          repeatCell: {
            range: { ...colRange(9, 10, FIRST - 1, LAST) },
            cell: { userEnteredFormat: { horizontalAlignment: "CENTER" } },
            fields: "userEnteredFormat.horizontalAlignment",
          },
        },
        ...[110, 125, 85].map((px, i) => ({
          updateDimensionProperties: {
            range: { sheetId, dimension: "COLUMNS", startIndex: 7 + i, endIndex: 8 + i },
            properties: { pixelSize: px },
            fields: "pixelSize",
          },
        })),
      ],
    },
  });
  console.log("Kolom ringkasan jadwal H:J ditulis. Selesai.");
}

main().catch((error) => {
  console.error(`\nGAGAL: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
