/**
 * One-time (and safe to re-run) preparation of the real Google Sheet for the web app.
 *
 *   npm run setup-sheet
 *
 * It never touches the manager's layout or formulas. It only:
 *   1. checks the service account can reach the sheet and that the manager's tabs exist;
 *   2. adds three tabs: "To Do", "Akun", "Log Aktivitas" (the "Akun" tab is hidden);
 *   3. adds six helper columns P:U to "Input Harian" (hidden), right of the manager's A:O;
 *   4. creates login accounts for everyone in "Pegawai" and writes starting PINs to
 *      data/pin-awal.txt (this machine only, git-ignored) — PINs are stored hashed.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { loadEnvConfig } from "@next/env";
import { hashPin, generatePin } from "../src/lib/pin";
import { GoogleSheetsTransport } from "../src/sheets/google-transport";
import { googleCredentials, RUTIN_HEADER, TAB } from "../src/sheets/config";
import { jakartaNow } from "../src/lib/time";

loadEnvConfig(process.cwd());

const INPUT_EXTRA_HEADER = [
  "ID Entri", "Mulai tercatat (server)", "Selesai tercatat (server)",
  "Terakhir diubah", "Alasan koreksi", "Sumber",
  "Detail Progress",
];
const TODO_HEADER = ["ID", "Tanggal", "Nama", "Kegiatan", "Uraian", "Status", "ID Entri", "Dibuat"];
const AKUN_HEADER = [
  "Nama", "Peran", "PIN (hash)", "Wajib ganti PIN", "Gagal berturut-turut",
  "Terkunci hingga (epoch ms)", "Login terakhir", "Aktif",
];
const LOG_HEADER = ["Waktu (WIB)", "Pengguna", "Aksi", "Objek", "Detail"];
const MANAGER_TABS = [TAB.input, TAB.pegawai, TAB.kegiatan, TAB.libur, TAB.laporan];

async function main() {
  const credentials = googleCredentials();
  const transport = new GoogleSheetsTransport(credentials);
  const { api, spreadsheetId } = transport.raw;

  console.log(`Menghubungi spreadsheet ${spreadsheetId} sebagai ${credentials.clientEmail} …`);
  let meta;
  try {
    meta = await api.spreadsheets.get({ spreadsheetId, fields: "properties.title,sheets.properties" });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/403|permission|not have/i.test(message)) {
      throw new Error(
        `Service account belum punya akses. Buka spreadsheet → Bagikan → tambahkan ${credentials.clientEmail} sebagai Editor, lalu jalankan ulang.`,
      );
    }
    if (/404|not found/i.test(message)) throw new Error("Spreadsheet tidak ditemukan. Periksa GOOGLE_SHEETS_SPREADSHEET_ID.");
    throw error;
  }
  const tabs = new Map(
    (meta.data.sheets ?? []).map((s) => [s.properties?.title ?? "", s.properties?.sheetId ?? 0]),
  );
  console.log(`Terhubung: “${meta.data.properties?.title}” dengan tab: ${[...tabs.keys()].join(", ")}`);

  const missing = MANAGER_TABS.filter((t) => !tabs.has(t));
  if (missing.length) {
    throw new Error(
      `Tab rancangan manager tidak ditemukan: ${missing.join(", ")}. Pastikan file Excel sudah diimpor utuh ke Google Sheets.`,
    );
  }

  // ── Sanity-check the imported formulas and cell formats ───────────────────
  const formulaCheck = await api.spreadsheets.values.get({
    spreadsheetId,
    range: `'${TAB.input}'!G5:N5`,
    valueRenderOption: "FORMULA",
  });
  const formulas = (formulaCheck.data.values?.[0] ?? []).filter((c) => String(c).startsWith("="));
  if (formulas.length < 5) {
    console.warn(
      "PERINGATAN: rumus di Input Harian (kolom G, K–O) tidak terbaca. Impor Excel mungkin mengubahnya. Web tetap menghitung sendiri, tetapi sheet Rekap/Laporan membutuhkan rumus itu.",
    );
  } else console.log(`Rumus Input Harian terbaca (${formulas.length} sel di baris 5).`);

  const requests: object[] = [];

  // ── New tabs ──────────────────────────────────────────────────────────────
  const newTabs: [string, string[], boolean][] = [
    [TAB.todo, TODO_HEADER, false],
    [TAB.rutinSelesai, [...RUTIN_HEADER], false],
    [TAB.akun, AKUN_HEADER, true],
    [TAB.log, LOG_HEADER, false],
  ];
  for (const [title, header, hidden] of newTabs) {
    if (tabs.has(title)) {
      console.log(`Tab “${title}” sudah ada, dilewati.`);
      continue;
    }
    requests.push({
      addSheet: {
        properties: {
          title,
          hidden,
          gridProperties: { rowCount: 1000, columnCount: header.length, frozenRowCount: 1 },
        },
      },
    });
  }
  if (requests.length) {
    await api.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
    console.log(`Tab baru dibuat: ${newTabs.filter(([t]) => !tabs.has(t)).map(([t]) => t).join(", ")}`);
  }
  for (const [title, header] of newTabs) {
    if (!tabs.has(title)) {
      await transport.writeRanges([{ range: `'${title}'!A1:${String.fromCharCode(64 + header.length)}1`, values: [header] }]);
    }
  }

  // ── Helper columns on Input Harian ────────────────────────────────────────
  const current = await api.spreadsheets.get({ spreadsheetId, fields: "sheets.properties" });
  const inputProps = (current.data.sheets ?? []).find((s) => s.properties?.title === TAB.input)?.properties;
  const inputId = inputProps?.sheetId ?? 0;
  // The manager's grid stops at column O; append empty columns on the right so P:V fit.
  const columnsNeeded = 22;
  const columnsNow = inputProps?.gridProperties?.columnCount ?? 15;
  if (columnsNow < columnsNeeded) {
    await api.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests: [{ appendDimension: { sheetId: inputId, dimension: "COLUMNS", length: columnsNeeded - columnsNow } }] },
    });
  }
  await transport.writeRanges([{ range: `'${TAB.input}'!P4:V4`, values: [INPUT_EXTRA_HEADER] }]);
  await api.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        {
          updateDimensionProperties: {
            range: { sheetId: inputId, dimension: "COLUMNS", startIndex: 15, endIndex: 21 },
            properties: { hiddenByUser: true },
            fields: "hiddenByUser",
          },
        },
      ],
    },
  });
  console.log("Kolom P:U di Input Harian disiapkan (disembunyikan; tampilkan lewat menu View → Hidden columns bila perlu audit).");

  // Date / time cells keep the manager's format; only set one where it is missing.
  const fmt = await api.spreadsheets.get({
    spreadsheetId,
    ranges: [`'${TAB.input}'!A5`, `'${TAB.input}'!E5`],
    fields: "sheets.data.rowData.values.userEnteredFormat.numberFormat",
  });
  const typeOf = (i: number) =>
    fmt.data.sheets?.[i]?.data?.[0]?.rowData?.[0]?.values?.[0]?.userEnteredFormat?.numberFormat?.type;
  const formatRequests: object[] = [];
  const setFormat = (startCol: number, endCol: number, type: string, pattern: string) =>
    formatRequests.push({
      repeatCell: {
        range: { sheetId: inputId, startRowIndex: 4, endRowIndex: 3004, startColumnIndex: startCol, endColumnIndex: endCol },
        cell: { userEnteredFormat: { numberFormat: { type, pattern } } },
        fields: "userEnteredFormat.numberFormat",
      },
    });
  if (!["DATE", "DATE_TIME"].includes(String(typeOf(0)))) setFormat(0, 1, "DATE", "dd mmm yyyy");
  if (!["TIME", "DATE_TIME"].includes(String(typeOf(1)))) setFormat(4, 6, "TIME", "HH:mm");
  if (formatRequests.length) {
    await api.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests: formatRequests } });
    console.log("Format tanggal/jam diterapkan pada sel yang belum berformat.");
  }

  // ── Accounts ──────────────────────────────────────────────────────────────
  const pegawai = await transport.readRange(`'${TAB.pegawai}'!A5:D12`);
  const akun = await transport.readRange(`'${TAB.akun}'!A2:H`);
  const existing = new Map(akun.map((r, i) => [String(r[0] ?? ""), { row: i + 2, hasHash: !!r[2] }]));
  const adminName = (process.env.SETUP_ADMIN_NAME ?? "Melisa Zahara").trim();
  const issued: string[] = [];
  const toAppend: (string | number)[][] = [];

  for (const row of pegawai) {
    const name = String(row[1] ?? "").trim();
    const jabatan = String(row[2] ?? "");
    if (!name) continue;
    const found = existing.get(name);
    if (found?.hasHash) continue; // never reissue a PIN that already exists
    const role = /head/i.test(jabatan) ? "Division Head" : name === adminName ? "Admin Analyst" : "Analyst";
    const pin = generatePin();
    issued.push(`${name.padEnd(28)} ${role.padEnd(14)} PIN awal: ${pin}`);
    const cells = [name, role, hashPin(pin), "YA", 0, 0, "", "YA"];
    if (found) {
      await transport.writeRanges([{ range: `'${TAB.akun}'!A${found.row}:H${found.row}`, values: [cells] }]);
    } else toAppend.push(cells);
  }
  if (toAppend.length) await transport.appendRows(TAB.akun, toAppend);

  if (issued.length) {
    const dir = join(process.cwd(), "data");
    await mkdir(dir, { recursive: true });
    const file = join(dir, "pin-awal.txt");
    await writeFile(
      file,
      `PIN awal Timesheet OCS (dibuat ${jakartaNow().date}).\n` +
        "Berikan masing-masing secara langsung, lalu HAPUS file ini. Setiap orang wajib menggantinya saat login pertama.\n\n" +
        issued.join("\n") + "\n",
      "utf8",
    );
    console.log(`\n${issued.length} akun dibuat. PIN awal ada di: ${file}`);
    console.log("(File itu tidak ikut git. Berikan PIN ke tiap orang, lalu hapus file-nya.)");
  } else console.log("\nSemua pegawai sudah punya akun; tidak ada PIN baru.");

  // Proves the write path works end to end, and leaves the first line of the audit trail.
  await transport.appendRows(TAB.log, [[`${jakartaNow().date}`, "setup-sheet", "Setup", "-", "Tab dan akun disiapkan"]]);
  console.log("Uji tulis ke Log Aktivitas berhasil.\n\nSelesai. Langkah berikutnya: npm run dev, lalu buka http://localhost:3000");
}

main().catch((error) => {
  console.error(`\nGAGAL: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
