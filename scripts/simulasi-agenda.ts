/**
 * DATA SIMULASI untuk melihat logika tab Daily / Weekly / Monthly / Agenda Mendatang / Selesai.
 * Semua baris bertanda di ID (`SIM-…`) dan kolom Sumber ("SIMULASI"); tampilan di layar tidak memuat tulisan simulasi dan tanggalnya dihitung
 * dari HARI INI, jadi selalu ada contoh untuk: hari-H, Overdue, pekan ini, bulan ini, mendatang, selesai biasa,
 * rangkaian bulanan yang sudah/belum selesai, plus centang rutin harian & mingguan.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/simulasi-agenda.ts                      -> HANYA melihat rencananya
 *   node node_modules/tsx/dist/cli.mjs scripts/simulasi-agenda.ts --tulis              -> membuat tab "Rutin Selesai" bila belum ada, lalu menulis baris SIMULASI
 *   node node_modules/tsx/dist/cli.mjs scripts/simulasi-agenda.ts --hapus              -> menghapus SEMUA baris SIMULASI (tab "Rutin Selesai" tetap ada)
 *   ... --nama "Nama Lengkap"                                                          -> pemilik centang rutin (default Melisa Zahara)
 *
 * Aman diulang: ID yang sudah ada tidak ditulis ulang. Tidak menyentuh 60 baris DUMMY di Input Harian maupun agenda asli.
 * Memakai transport Google dari .env, jadi baris masuk ke Database asli yang sama dengan production
 * (production tidak membaca tab Jadwal/Rutin Selesai, jadi tidak terpengaruh).
 */
import { loadEnvConfig } from "@next/env";
import { monthEnd, weekRange } from "../src/domain/jadwal";
import { GoogleSheetsTransport } from "../src/sheets/google-transport";
import { googleCredentials, RUTIN_HEADER, TAB } from "../src/sheets/config";
import type { CellValue } from "../src/sheets/transport";
import { addDays, dateToSerial, todayJakarta } from "../src/lib/time";

loadEnvConfig(process.cwd());

const mode = process.argv.includes("--tulis") ? "tulis" : process.argv.includes("--hapus") ? "hapus" : "lihat";
const nameArg = process.argv.indexOf("--nama");
const NAMA = nameArg > 0 ? String(process.argv[nameArg + 1] ?? "").trim() : "Melisa Zahara";
const TAG = "SIMULASI";

const today = todayJakarta();
const week = weekRange(today);
const eom = monthEnd(today);

/** Tanggal di bulan berjalan pada hari ke-`day` (dipotong ke akhir bulan). */
const inMonth = (day: number): string => `${today.slice(0, 8)}${String(Math.min(day, Number(eom.slice(8)))).padStart(2, "0")}`;
/** Bulan ke-`back` sebelum bulan berjalan, hari ke-`day`. */
function monthsBack(back: number, day: number): string {
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7)) - back;
  while (m < 1) {
    m += 12;
    y -= 1;
  }
  return `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

interface Sim {
  id: string;
  start: string;
  due: string;
  code: string;
  title: string;
  bab: string;
  sub: string;
  output: string;
  status: "Belum" | "Selesai" | "Berjalan";
  done?: string;
}

// Judul dan bab memakai nama agenda yang nyata supaya tampilan terlihat seperti data sungguhan.
// Penanda hapus HANYA di ID (`SIM-…`) dan kolom Sumber ("SIMULASI"); tidak ada tulisan simulasi di layar.
const sims: Sim[] = [];
const add = (
  id: string, due: string, code: string, title: string, bab: string, sub: string, output: string,
  status: Sim["status"] = "Belum", start = due,
) => sims.push({ id: `SIM-${id}`, start, due, code, title, bab, sub, output, status, done: status === "Selesai" ? due : undefined });

const BAB4 = "4. Penanganan Keluhan & VoC";
add("hari-h", today, "K05", "Laporan komplain bulanan (statistik, jenis masalah, solusi, kepatuhan SLA)", BAB4, "Laporan komplain bulanan", "Laporan komplain bulanan");
add("overdue", addDays(today, -5), "K12", "Rekap pencapaian SLA per cabang & parameter (F-OCS-05-03)", "3. SLA & Standar Layanan", "Rekap pencapaian SLA cabang", "Rekap SLA bulanan");
const fri = addDays(week.start, 4);
add("pekan", fri > today ? fri : addDays(today, 1), "K08", "Monitoring media sosial & ulasan online", BAB4, "Monitoring media sosial & ulasan online", "Rekap sentimen & topik");
const bulan = inMonth(Math.max(Number(week.end.slice(8)) + 2, 20));
if (bulan > week.end) add("bulan", bulan, "K28", "Laporan CX Bulanan ke Direktur Operasi", "5. Strategi, KPI & pelaporan", "Laporan CX bulanan", "Laporan CX bulanan");
add("mendatang", addDays(today, 75), "K29", "Forum CX Gapura", "5. Strategi, KPI & pelaporan", "Forum CX", "Bahan & notulen Forum CX");
add("selesai", addDays(today, -3), "K24", "Penetapan kerangka CJM 2027 (LOB, persona, batas journey)", "4. CJM, insight & BIA", "Penyusunan CJM", "Kerangka CJM 2027", "Selesai");
// Rangkaian bulanan: 6 bulan berurutan (judul & kode sama) = dikenali sebagai rutin bulanan.
for (let back = 5; back >= 0; back--) {
  add(`bulananA-${back}`, monthsBack(back, 4), "K16", "Rekap Index CSS JOUMPA B2C (survei pasca layanan)", "3. SLA & Standar Layanan", "Rekap Index CSS JOUMPA B2C", "Rekap Index Likert", "Selesai");
  add(`bulananB-${back}`, monthsBack(back, 23), "K09", "Koordinasi coaching tindak lanjut keluhan petugas", BAB4, "Koordinasi coaching tindak lanjut", "Catatan coaching & tindak lanjut", back === 0 ? "Belum" : "Selesai");
}

interface Rutin {
  code: string;
  frequency: "Harian" | "Mingguan";
  period: string;
  doneAt: string;
}
const rutin: Rutin[] = [
  { code: "K01", frequency: "Harian", period: today, doneAt: `${today} 08:30:00` },
  { code: "K01", frequency: "Harian", period: addDays(today, -1), doneAt: `${addDays(today, -1)} 09:00:00` },
  { code: "K03", frequency: "Mingguan", period: week.start, doneAt: `${today} 08:45:00` },
  { code: "K03", frequency: "Mingguan", period: addDays(week.start, -7), doneAt: `${addDays(week.start, -7)} 15:00:00` },
];

const serial = (d: string): CellValue => (d ? dateToSerial(d) : "");
const jadwalRow = (s: Sim): CellValue[] => [
  s.id, serial(s.start), serial(s.due), s.code, s.title, s.bab, s.sub, s.output, "Staf OCS", "Analyst",
  s.status, serial(s.done ?? ""), "", "", "-", TAG,
];
const rutinRow = (r: Rutin): CellValue[] => [`${r.code}|${NAMA}|${r.period}`, r.code, NAMA, r.frequency, r.period, r.doneAt, TAG];

async function main() {
  const transport = new GoogleSheetsTransport(googleCredentials());
  const { api, spreadsheetId } = transport.raw;
  console.log(`Mode: ${mode.toUpperCase()} | hari ini ${today} | pekan ${week.start}..${week.end} | akhir bulan ${eom} | pemilik rutin: ${NAMA}`);

  const meta = await api.spreadsheets.get({ spreadsheetId, fields: "sheets.properties" });
  const tabs = new Map((meta.data.sheets ?? []).map((s) => [s.properties?.title ?? "", s.properties?.sheetId ?? 0]));
  if (!tabs.has(TAB.jadwal)) throw new Error(`Tab “${TAB.jadwal}” belum ada. Jalankan import-jadwal.ts --tulis dulu.`);

  const jadwal = await transport.readRange(`'${TAB.jadwal}'!A2:A`);
  const jadwalIds = jadwal.map((r) => String(r[0] ?? "").trim());
  const rutinTab = tabs.has(TAB.rutinSelesai);
  const rutinRows = rutinTab ? await transport.readRange(`'${TAB.rutinSelesai}'!A2:G`) : [];

  if (mode === "hapus") {
    const ranges: string[] = [];
    jadwalIds.forEach((id, i) => id.startsWith("SIM-") && ranges.push(`'${TAB.jadwal}'!A${i + 2}:P${i + 2}`));
    rutinRows.forEach((r, i) => String(r[6] ?? "") === TAG && ranges.push(`'${TAB.rutinSelesai}'!A${i + 2}:G${i + 2}`));
    console.log(`Akan dihapus: ${ranges.length} baris SIMULASI.`);
    if (ranges.length) await transport.clearRanges(ranges);
    console.log("Selesai.");
    return;
  }

  const freshJ = sims.filter((s) => !jadwalIds.includes(s.id));
  const existingR = new Set(rutinRows.map((r) => String(r[0] ?? "")));
  const freshR = rutin.filter((r) => !existingR.has(`${r.code}|${NAMA}|${r.period}`));
  console.log(`Jadwal: ${freshJ.length} baris baru dari ${sims.length}. Rutin Selesai: ${freshR.length} baris baru dari ${rutin.length}${rutinTab ? "" : " (tab belum ada, akan dibuat)"}.`);
  for (const s of sims) console.log(`  ${s.status.padEnd(8)} ${s.start === s.due ? s.due : `${s.start}..${s.due}`}  ${s.code} ${s.title.slice(0, 70)}`);
  if (mode === "lihat") {
    console.log("\nTidak ada yang ditulis. Jalankan ulang dengan --tulis.");
    return;
  }

  if (!rutinTab) {
    await api.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: [{ addSheet: { properties: { title: TAB.rutinSelesai, gridProperties: { rowCount: 2000, columnCount: RUTIN_HEADER.length, frozenRowCount: 1 } } } }],
      },
    });
    await transport.writeRanges([{ range: `'${TAB.rutinSelesai}'!A1:G1`, values: [[...RUTIN_HEADER]] }]);
    console.log(`Tab “${TAB.rutinSelesai}” dibuat.`);
  }
  if (freshJ.length) await transport.appendRows(TAB.jadwal, freshJ.map(jadwalRow));
  if (freshR.length) await transport.appendRows(TAB.rutinSelesai, freshR.map(rutinRow));
  console.log(`Ditulis: ${freshJ.length} baris Jadwal, ${freshR.length} baris Rutin Selesai. Hapus nanti dengan --hapus.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
