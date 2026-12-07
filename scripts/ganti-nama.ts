/**
 * Mengganti nama orang di Database (Google Sheet) secara konsisten di semua tab.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/ganti-nama.ts "Nama Lama" "Nama Baru"           -> HANYA melihat sel yang akan diubah
 *   node node_modules/tsx/dist/cli.mjs scripts/ganti-nama.ts "Nama Lama" "Nama Baru" --tulis   -> menulis perubahan
 *
 * Hanya sel yang isinya PERSIS nama lama (atau teks bebas yang memuatnya, di kolom teks bebas yang terdaftar) yang diganti,
 * dan hanya di kolom-kolom yang memang menyimpan teks (bukan kolom rumus). Tab Laporan Direksi tidak disentuh (rumus).
 */
import { loadEnvConfig } from "@next/env";
import { GoogleSheetsTransport } from "../src/sheets/google-transport";
import { googleCredentials, TAB } from "../src/sheets/config";
import { indexToColumn, type CellValue } from "../src/sheets/transport";

loadEnvConfig(process.cwd());

const [oldArg, newArg] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const write = process.argv.includes("--tulis");
if (!oldArg || !newArg) throw new Error('Pakai: ganti-nama.ts "Nama Lama" "Nama Baru" [--tulis]');
const oldName: string = oldArg;
const newName: string = newArg;

/** Kolom (huruf) yang memuat nama orang per tab; `free` = teks bebas yang boleh memuat nama di tengah kalimat. */
const COLUMNS: { tab: string; exact: string[]; free?: string[] }[] = [
  { tab: TAB.input, exact: ["B"] },
  { tab: TAB.pegawai, exact: ["A", "B"] },
  { tab: TAB.todo, exact: ["C"] },
  { tab: TAB.akun, exact: ["A"] },
  { tab: TAB.rutinSelesai, exact: ["C"], free: ["A"] },
  { tab: TAB.log, exact: ["B"], free: ["D", "E"] },
  { tab: TAB.jadwal, exact: [] },
];

const transport = new GoogleSheetsTransport(googleCredentials());

async function main() {
  const updates: { range: string; values: CellValue[][] }[] = [];
  for (const spec of COLUMNS) {
    const rows = await transport.readRange(`'${spec.tab}'!A1:Z3000`);
    const header = rows[0] ?? [];
    let n = 0;
    const found: string[] = [];
    rows.forEach((row, r) => {
      if (r === 0) return;
      row.forEach((cell, c) => {
        if (typeof cell !== "string" || !cell.includes(oldName)) return;
        const col = indexToColumn(c + 1);
        const isExact = spec.exact.includes(col) && cell.trim() === oldName;
        const isFree = (spec.free ?? []).includes(col);
        if (isExact || isFree) {
          n++;
          updates.push({ range: `'${spec.tab}'!${col}${r + 1}:${col}${r + 1}`, values: [[cell.split(oldName).join(newName)]] });
        } else if (!found.includes(col)) {
          found.push(col);
        }
      });
    });
    const skipped = found.length ? `  | kolom lain memuat nama (TIDAK diubah): ${found.map((c) => `${c}=${String(header[(c.charCodeAt(0) - 65)] ?? "?")}`).join(", ")}` : "";
    console.log(`${spec.tab}: ${n} sel${skipped}`);
  }
  console.log(`Total ${updates.length} sel.`);
  if (!write) {
    console.log("Mode lihat saja. Tambahkan --tulis untuk menulis.");
    return;
  }
  for (let i = 0; i < updates.length; i += 200) await transport.writeRanges(updates.slice(i, i + 200));
  console.log("Selesai ditulis.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
