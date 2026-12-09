/**
 * Menambah satu kegiatan ke tab Kegiatan di Database Supabase (sama dengan Pengaturan > Kegiatan > Tambah).
 * Tanpa --jalan hanya memeriksa dan menampilkan rencananya (tidak menulis apa pun).
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/tambah-kegiatan.ts
 *   node node_modules/tsx/dist/cli.mjs scripts/tambah-kegiatan.ts --jalan
 */
import { loadEnvConfig } from "@next/env";
import { SupabaseTransport } from "../src/sheets/supabase-transport";

loadEnvConfig(process.cwd());

// Sama dengan src/data/master.ts (tidak diimpor karena file itu server-only).
const KEGIATAN_FIRST_ROW = 5;
const KEGIATAN_LAST_ROW = 73;
const NAME = "Build/Deploy/Maintenance/Update Fitur Tools Dashboard WebApps OCS / CX";
const GROUP_PREFIX = "9";
const DESCRIPTION = "Pengembangan dan pemeliharaan tools dashboard WebApps OCS / CX.";
const FREQUENCY = "Berkala";

const text = (v: unknown): string => (v === undefined || v === null ? "" : String(v).trim());

async function main(): Promise<void> {
  const go = process.argv.includes("--jalan");
  const db = new SupabaseTransport({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL!,
    serverKey: process.env.SUPABASE_SECRET_KEY!,
  });
  const rows = await db.readRange(`'Kegiatan'!A${KEGIATAN_FIRST_ROW}:G${KEGIATAN_LAST_ROW}`);
  const used = new Set<number>();
  const groups = rows.map((r) => text(r[6])).filter(Boolean);
  const group = groups.find((g) => g.startsWith(GROUP_PREFIX));
  console.log("Kelompok yang ada:", groups.join(" | "));
  if (!group) throw new Error(`Kelompok berawalan ${GROUP_PREFIX} tidak ditemukan.`);

  const inGroup = rows.filter((r) => text(r[2]) === group);
  console.log(`Kegiatan di "${group}":`);
  inGroup.forEach((r) => console.log(`  ${text(r[1])}  ${text(r[0])}`));

  if (rows.some((r) => text(r[0]).toLowerCase() === NAME.toLowerCase())) {
    console.log("Sudah ada, tidak ada yang diubah.");
    return;
  }
  // Kode: X berikutnya yang belum dipakai.
  const codes = new Set(rows.map((r) => text(r[1]).toUpperCase()));
  let n = 1;
  while (codes.has(`X${String(n).padStart(2, "0")}`)) n++;
  const code = `X${String(n).padStart(2, "0")}`;

  rows.forEach((r, i) => { if (text(r[0])) used.add(KEGIATAN_FIRST_ROW + i); });
  let row: number | null = null;
  for (let r = KEGIATAN_FIRST_ROW; r <= KEGIATAN_LAST_ROW; r++) if (!used.has(r)) { row = r; break; }
  if (row === null) throw new Error("Daftar kegiatan penuh.");

  console.log(`Rencana: baris ${row}: ${code} | ${group} | ${NAME}`);
  if (!go) { console.log("(Periksa saja. Tambahkan --jalan untuk menulis.)"); return; }
  await db.writeRanges([{ range: `'Kegiatan'!A${row}:E${row}`, values: [[NAME, code, group, DESCRIPTION, FREQUENCY]] }]);
  console.log("Tertulis.");
}

main().catch((e) => { console.error(e); process.exit(1); });
