/**
 * Mengisi tab "Jadwal" di Google Sheet dari docs/jadwal-2027.json (dibuat scripts/export-jadwal.py).
 *
 *   npm run import-jadwal                 -> HANYA melihat apa yang akan dilakukan (tidak menulis)
 *   npm run import-jadwal -- --tulis      -> membuat tab bila belum ada dan menambah agenda baru
 *   npm run import-jadwal -- --tulis --email "Nama Lengkap=nama@contoh.id"
 *
 * Aman dijalankan ulang: agenda dengan ID yang sudah ada TIDAK ditimpa (status/catatan yang sudah
 * diubah orang tetap utuh); hanya ID baru yang ditambahkan. Tab milik manager tidak disentuh.
 * `--email` menambah kolom "Email" (kolom I) di tab Akun (tersembunyi) untuk pengingat Apps Script.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadEnvConfig } from "@next/env";
import { jakartaNow, dateToSerial } from "../src/lib/time";
import { GoogleSheetsTransport } from "../src/sheets/google-transport";
import { googleCredentials, JADWAL_HEADER, TAB } from "../src/sheets/config";
import type { CellValue } from "../src/sheets/transport";

loadEnvConfig(process.cwd());

const write = process.argv.includes("--tulis");
const emails = new Map<string, string>();
process.argv.forEach((arg, i) => {
  if (arg === "--email") {
    const [name, address] = String(process.argv[i + 1] ?? "").split("=");
    if (name && address && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address.trim())) emails.set(name.trim(), address.trim());
    else throw new Error('Format --email: "Nama Lengkap=alamat@domain"');
  }
});

interface Payload {
  header: string[];
  rows: string[][];
}

async function main() {
  const payload = JSON.parse(await readFile(join(process.cwd(), "docs", "jadwal-2027.json"), "utf-8")) as Payload;
  if (payload.header.join("|") !== JADWAL_HEADER.join("|")) {
    throw new Error("Header jadwal-2027.json berbeda dari JADWAL_HEADER. Jalankan ulang scripts/export-jadwal.py.");
  }

  const credentials = googleCredentials();
  const transport = new GoogleSheetsTransport(credentials);
  const { api, spreadsheetId } = transport.raw;
  console.log(write ? "MODE TULIS" : "MODE LIHAT (tambahkan --tulis untuk menulis)");

  const meta = await api.spreadsheets.get({ spreadsheetId, fields: "sheets.properties" });
  const tabs = new Map((meta.data.sheets ?? []).map((s) => [s.properties?.title ?? "", s.properties?.sheetId ?? 0]));
  for (const t of [TAB.kegiatan, TAB.akun, TAB.log]) {
    if (!tabs.has(t)) throw new Error(`Tab “${t}” tidak ditemukan. Jalankan npm run setup-sheet dulu.`);
  }

  // Setiap kode agenda harus ada di tab Kegiatan, kalau tidak tombol Mulai tidak bisa membuka timer.
  const kegiatan = await transport.readRange(`'${TAB.kegiatan}'!A5:B73`);
  const codes = new Set(kegiatan.map((r) => String(r[1] ?? "").trim()).filter(Boolean));
  const missing = [...new Set(payload.rows.map((r) => r[3]!).filter((c) => !codes.has(c)))];
  if (missing.length) throw new Error(`Kode kegiatan tidak ada di tab Kegiatan: ${missing.join(", ")}`);
  console.log(`Kode kegiatan: semua ${new Set(payload.rows.map((r) => r[3])).size} kode ada di tab Kegiatan.`);

  const exists = tabs.has(TAB.jadwal);
  const existingIds = new Set<string>();
  if (exists) {
    for (const r of await transport.readRange(`'${TAB.jadwal}'!A2:A`)) {
      const id = String(r[0] ?? "").trim();
      if (id) existingIds.add(id);
    }
  }
  const fresh = payload.rows.filter((r) => !existingIds.has(r[0]!));
  console.log(
    `Tab “${TAB.jadwal}”: ${exists ? `sudah ada (${existingIds.size} agenda)` : "belum ada, akan dibuat"}; ` +
      `${fresh.length} agenda baru dari ${payload.rows.length}.`,
  );

  if (!write) {
    const byMonth = new Map<string, number>();
    for (const r of fresh) byMonth.set(r[2]!.slice(0, 7), (byMonth.get(r[2]!.slice(0, 7)) ?? 0) + 1);
    console.log("Per bulan (tenggat):", [...byMonth.entries()].map(([m, n]) => `${m}=${n}`).join("  "));
    if (emails.size) console.log("Email yang akan ditulis ke tab Akun:", [...emails.keys()].join(", "));
    console.log("\nTidak ada yang ditulis. Jalankan ulang dengan --tulis bila sudah sesuai.");
    return;
  }

  // ── Buat tab ────────────────────────────────────────────────────────────────
  if (!exists) {
    const res = await api.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: [
          { addSheet: { properties: { title: TAB.jadwal, gridProperties: { rowCount: 1000, columnCount: JADWAL_HEADER.length, frozenRowCount: 1 } } } },
        ],
      },
    });
    const sheetId = res.data.replies?.[0]?.addSheet?.properties?.sheetId ?? 0;
    await transport.writeRanges([{ range: `'${TAB.jadwal}'!A1:P1`, values: [[...JADWAL_HEADER]] }]);
    const dateCols = [1, 2, 11]; // Mulai, Tenggat, Tanggal selesai
    const widths: [number, number][] = [[0, 120], [1, 95], [2, 95], [3, 55], [4, 420], [5, 210], [6, 190], [7, 240], [8, 170], [9, 150], [10, 85], [11, 105], [12, 200], [13, 260], [14, 95], [15, 110]];
    await api.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: [
          ...dateCols.map((c) => ({
            repeatCell: {
              range: { sheetId, startRowIndex: 1, endRowIndex: 1000, startColumnIndex: c, endColumnIndex: c + 1 },
              cell: { userEnteredFormat: { numberFormat: { type: "DATE", pattern: "dd mmm yyyy" } } },
              fields: "userEnteredFormat.numberFormat",
            },
          })),
          {
            repeatCell: {
              range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: JADWAL_HEADER.length },
              cell: { userEnteredFormat: { textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } }, backgroundColor: { red: 0.106, green: 0.369, blue: 0.278 } } },
              fields: "userEnteredFormat(textFormat,backgroundColor)",
            },
          },
          {
            setDataValidation: {
              range: { sheetId, startRowIndex: 1, endRowIndex: 1000, startColumnIndex: 10, endColumnIndex: 11 },
              rule: {
                condition: { type: "ONE_OF_LIST", values: ["Belum", "Berjalan", "Selesai", "Tunda", "Batal"].map((v) => ({ userEnteredValue: v })) },
                showCustomUi: true,
                strict: true,
              },
            },
          },
          ...widths.map(([c, px]) => ({
            updateDimensionProperties: {
              range: { sheetId, dimension: "COLUMNS", startIndex: c, endIndex: c + 1 },
              properties: { pixelSize: px },
              fields: "pixelSize",
            },
          })),
        ],
      },
    });
    console.log(`Tab “${TAB.jadwal}” dibuat dengan format tanggal, daftar Status, dan lebar kolom.`);
  }

  // ── Tambah agenda baru (tanggal sebagai angka serial, mode RAW) ─────────────
  if (fresh.length) {
    const serial = (d: string): CellValue => (d ? dateToSerial(d) : "");
    const values: CellValue[][] = fresh.map((r) => [r[0]!, serial(r[1]!), serial(r[2]!), ...r.slice(3).map((c, i) => (i === 8 ? serial(c) : c))]);
    await transport.appendRows(TAB.jadwal, values);
    console.log(`${values.length} agenda ditambahkan.`);
  } else console.log("Tidak ada agenda baru; tab sudah lengkap.");

  // ── Email untuk pengingat (tab Akun, kolom I) ───────────────────────────────
  if (emails.size) {
    // Tab Akun semula hanya 8 kolom (A:H); tambah kolom bila grid belum cukup untuk kolom I.
    const akunMeta = await api.spreadsheets.get({ spreadsheetId, fields: "sheets.properties" });
    const akunProps = (akunMeta.data.sheets ?? []).find((s) => s.properties?.title === TAB.akun)?.properties;
    const cols = akunProps?.gridProperties?.columnCount ?? 0;
    if (akunProps?.sheetId !== undefined && akunProps.sheetId !== null && cols < 9) {
      await api.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: { requests: [{ appendDimension: { sheetId: akunProps.sheetId, dimension: "COLUMNS", length: 9 - cols } }] },
      });
      console.log(`Tab “${TAB.akun}”: ditambah ${9 - cols} kolom untuk Email.`);
    }
    const akun =await transport.readRange(`'${TAB.akun}'!A1:I`);
    const header = akun[0] ?? [];
    if (String(header[8] ?? "") !== "Email") await transport.writeRanges([{ range: `'${TAB.akun}'!I1`, values: [["Email"]] }]);
    const updates = [];
    for (const [name, address] of emails) {
      const idx = akun.findIndex((r, i) => i > 0 && String(r[0] ?? "").trim() === name);
      if (idx < 0) {
        console.warn(`PERINGATAN: nama “${name}” tidak ada di tab Akun; email dilewati.`);
        continue;
      }
      updates.push({ range: `'${TAB.akun}'!I${idx + 1}`, values: [[address]] });
    }
    if (updates.length) {
      await transport.writeRanges(updates);
      console.log(`${updates.length} email ditulis ke tab Akun (kolom I).`);
    }
  }

  await transport.appendRows(TAB.log, [[`${jakartaNow().date}`, "import-jadwal", "Impor", TAB.jadwal, `${fresh.length} agenda baru`]]);
  console.log("\nSelesai.");
}

main().catch((error) => {
  console.error(`\nGAGAL: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
