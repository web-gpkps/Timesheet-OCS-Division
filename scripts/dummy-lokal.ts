/**
 * Cadangan LOKAL data uji (DUMMY di Input Harian, SIMULASI di Jadwal dan Rutin Selesai), supaya bisa dipakai lagi untuk uji coba
 * di server lokal setelah barisnya dihapus dari Database asli.
 *
 *   NODE_OPTIONS="--conditions=react-server" SHEETS_TRANSPORT=supabase node node_modules/tsx/dist/cli.mjs scripts/dummy-lokal.ts --cadangkan
 *       -> membaca baris DUMMY/SIMULASI dan menyimpannya ke docs/data-dummy-lokal/dummy-lokal.json (folder docs/ tidak pernah di-push)
 *   ... scripts/dummy-lokal.ts --hapus-simulasi
 *       -> mengosongkan baris SIMULASI di Jadwal dan Rutin Selesai (baris DUMMY dihapus oleh scripts/data-dummy.ts --hapus)
 *
 * Memakai SHEETS_TRANSPORT dari lingkungan (isi "supabase": penyimpanan utama; Google Sheet menyusul lewat sinkron).
 * Memuat ulang di lokal: jalankan server offline dengan DUMMY_LOKAL=1 (lihat src/sheets/index.ts), data masuk ke memori saja.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

const OUT_DIR = join(process.cwd(), "docs", "data-dummy-lokal");
const OUT = join(OUT_DIR, "dummy-lokal.json");

async function main() {
  const mode = process.argv.includes("--hapus-simulasi") ? "hapus-simulasi" : process.argv.includes("--cadangkan") ? "cadangkan" : "";
  if (!mode) throw new Error("Pakai --cadangkan atau --hapus-simulasi.");
  const { getTransport } = await import("../src/sheets");
  const { TAB, INPUT_FIRST_ROW, INPUT_LAST_ROW } = await import("../src/sheets/config");
  const transport = getTransport();
  console.log(`Mode: ${mode.toUpperCase()} | penyimpanan: ${process.env.SHEETS_TRANSPORT}`);

  const input = await transport.readRange(`'${TAB.input}'!A${INPUT_FIRST_ROW}:V${INPUT_LAST_ROW}`);
  const jadwal = await transport.readRange(`'${TAB.jadwal}'!A2:P2000`);
  const rutin = await transport.readRange(`'${TAB.rutinSelesai}'!A2:G20000`);

  const dummy = input
    .map((sel, i) => ({ baris: INPUT_FIRST_ROW + i, sel }))
    .filter((r) => String(r.sel[3] ?? "").startsWith("DUMMY"));
  const sim = jadwal.map((sel, i) => ({ baris: 2 + i, sel })).filter((r) => String(r.sel[0] ?? "").startsWith("SIM-"));
  const rutinSim = rutin.map((sel, i) => ({ baris: 2 + i, sel })).filter((r) => String(r.sel[6] ?? "") === "SIMULASI");
  console.log(`Ditemukan: ${dummy.length} baris DUMMY (Input Harian), ${sim.length} baris SIMULASI (Jadwal), ${rutinSim.length} baris SIMULASI (Rutin Selesai).`);

  if (mode === "cadangkan") {
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(
      OUT,
      JSON.stringify(
        {
          dibuat: new Date().toISOString(),
          catatan: "Cadangan lokal data uji. Tanggal SIMULASI tetap sesuai hari pembuatan (2026-12-08).",
          input: dummy,
          jadwal: sim,
          rutinSelesai: rutinSim,
        },
        null,
        1,
      ),
      "utf-8",
    );
    console.log(`Tersimpan: ${OUT}`);
    return;
  }

  const ranges = [
    ...sim.map((r) => `'${TAB.jadwal}'!A${r.baris}:P${r.baris}`),
    ...rutinSim.map((r) => `'${TAB.rutinSelesai}'!A${r.baris}:G${r.baris}`),
  ];
  console.log(`Akan dikosongkan: ${ranges.length} baris SIMULASI.`);
  if (ranges.length) await transport.clearRanges(ranges);
  console.log("Selesai.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
