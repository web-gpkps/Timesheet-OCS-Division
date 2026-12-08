/**
 * Salin isi Google Sheet ke Supabase (sekali jalan, saat migrasi). Sheet hanya DIBACA; yang ditulis hanya Supabase.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/import-ke-supabase.ts            # lihat rencana (tidak menulis)
 *   node node_modules/tsx/dist/cli.mjs scripts/import-ke-supabase.ts --tulis    # tulis (menolak bila tab tujuan sudah berisi)
 *   node node_modules/tsx/dist/cli.mjs scripts/import-ke-supabase.ts --tulis --timpa   # kosongkan tab tujuan dulu
 *
 * Kolom rumus milik manager (Input Harian G dan K–O, Kegiatan H–J, Libur D) tidak disalin: Sheet yang
 * menghitungnya dan aplikasi tidak membacanya. Tab Akun tidak disalin (akun pindah ke Supabase Auth).
 * Tab "Laporan Direksi" disalin sebagai nilai, hanya untuk dibaca aplikasi.
 */
import { loadEnvConfig } from "@next/env";
import { MIRROR_TABS } from "../src/sheets/mirror-map";
import { GoogleSheetsTransport } from "../src/sheets/google-transport";
import { googleCredentials } from "../src/sheets/config";
import { SupabaseTransport } from "../src/sheets/supabase-transport";
import type { CellValue } from "../src/sheets/transport";

loadEnvConfig(process.cwd());

const write = process.argv.includes("--tulis");
const overwrite = process.argv.includes("--timpa");

async function main(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.SUPABASE_SECRET_KEY!;
  const sheet = new GoogleSheetsTransport(googleCredentials());
  const db = new SupabaseTransport({ url, serverKey: key });

  for (const t of MIRROR_TABS) {
    const rows = await sheet.readRange(`'${t.tab}'!${t.importRange}`);
    const kept: [number, CellValue[]][] = [];
    rows.forEach((cells, index) => {
      const copy = cells.slice();
      for (const [from, to] of t.formulaCols) for (let c = from; c <= to; c++) if (c - 1 < copy.length) copy[c - 1] = "";
      while (copy.length > 0 && copy[copy.length - 1] === "") copy.pop();
      if (copy.length > 0) kept.push([index + 1, copy]);
    });
    console.log(`${t.tab.padEnd(18)} baris terisi: ${String(kept.length).padStart(5)}  (${t.mode})`);
    if (!write) continue;

    const existing = await db.readRange(`'${t.tab}'!A1:A`);
    if (existing.length > 0 && !overwrite) {
      console.log(`  → dilewati: tab tujuan sudah berisi ${existing.length} baris (pakai --timpa untuk menimpa)`);
      continue;
    }
    if (existing.length > 0) {
      await db.clearRanges([`'${t.tab}'!A1:AZ`]);
    }
    // Kirim per blok baris berurutan, maksimal 150 baris per panggilan.
    let i = 0;
    while (i < kept.length) {
      const first = kept[i]![0];
      const block: CellValue[][] = [kept[i]![1]];
      while (i + 1 < kept.length && kept[i + 1]![0] === first + block.length && block.length < 150) {
        i++;
        block.push(kept[i]![1]);
      }
      await db.writeRanges([{ range: `'${t.tab}'!A${first}`, values: block }]);
      i++;
    }
    const back = await db.readRange(`'${t.tab}'!A1:AZ`);
    const same = JSON.stringify(back.map((r) => r)) === JSON.stringify(
      (() => {
        const out: CellValue[][] = [];
        for (const [row, cells] of kept) {
          while (out.length < row - 1) out.push([]);
          out[row - 1] = cells;
        }
        return out;
      })(),
    );
    console.log(`  → ditulis dan diverifikasi: ${same ? "identik" : "BEDA"}`);
    if (!same) process.exitCode = 1;
  }
  if (!write) console.log("\nTidak ada yang ditulis (tambahkan --tulis).");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
