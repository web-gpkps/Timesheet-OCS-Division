/**
 * Menambah kolom "Detail Progress" (V) di tab Input Harian pada Sheet asli. Aman diulang.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/tambah-kolom-progress.ts
 *
 * Hanya dua hal: memperlebar grid sampai kolom V bila perlu, dan menulis judul di V4 bila masih kosong.
 * Rumus dan kolom rancangan manager (A:O) maupun kolom bantu (P:U) tidak disentuh.
 * Kolom V sengaja dibiarkan terlihat: isinya baris teks yang bisa dibaca langsung.
 */
import { loadEnvConfig } from "@next/env";
import { GoogleSheetsTransport } from "../src/sheets/google-transport";
import { googleCredentials, TAB } from "../src/sheets/config";

loadEnvConfig(process.cwd());

const HEADER = "Detail Progress";
const NEED_COLUMNS = 22;

async function main() {
  const transport = new GoogleSheetsTransport(googleCredentials());
  const { api, spreadsheetId } = transport.raw;

  const meta = await api.spreadsheets.get({ spreadsheetId, fields: "sheets.properties" });
  const props = (meta.data.sheets ?? []).find((s) => s.properties?.title === TAB.input)?.properties;
  if (!props) throw new Error(`Tab “${TAB.input}” tidak ditemukan.`);
  const sheetId = props.sheetId ?? 0;
  const columns = props.gridProperties?.columnCount ?? 0;

  if (columns < NEED_COLUMNS) {
    await api.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests: [{ appendDimension: { sheetId, dimension: "COLUMNS", length: NEED_COLUMNS - columns } }] },
    });
    console.log(`Grid diperlebar dari ${columns} ke ${NEED_COLUMNS} kolom.`);
  } else console.log(`Grid sudah ${columns} kolom.`);

  const current = await transport.readRange(`'${TAB.input}'!V4:V4`);
  const existing = String(current[0]?.[0] ?? "").trim();
  if (existing && existing !== HEADER) {
    throw new Error(`V4 sudah berisi “${existing}”, bukan judul kolom progress. Dihentikan agar tidak menimpa.`);
  }
  if (existing === HEADER) {
    console.log("Judul V4 sudah ada.");
    return;
  }
  await transport.writeRanges([{ range: `'${TAB.input}'!V4:V4`, values: [[HEADER]] }]);
  console.log(`Judul “${HEADER}” ditulis di V4.`);
}

main().catch((error) => {
  console.error(`GAGAL: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
