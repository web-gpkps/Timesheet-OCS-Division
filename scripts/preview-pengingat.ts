/**
 * Pratinjau pengingat email TANPA mengirim apa pun (membaca berkas fixture lokal, bukan Sheet).
 *
 *   npm run preview-pengingat -- 2027-01-04        -> isi email tiap orang pada tanggal itu
 *   npm run preview-pengingat -- --bulan 2027-04   -> jumlah email dan butir per hari kerja dalam sebulan
 *
 * Logikanya memakai scripts/apps-script/Pengingat.gs yang sama persis dengan yang berjalan di Apps Script.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

interface Mod {
  isWorkday_(s: string, hol: Record<string, string>): boolean;
  remindersFor_(agendas: unknown[], person: unknown, today: string, hol: Record<string, string>, kegiatan: unknown[]): {
    offsets: unknown[];
    sekali: unknown[];
    rutin: unknown[];
  };
  buildDigest_(person: unknown, rem: unknown, today: string, url: string): { subject: string; text: string; count: number } | null;
}

const root = process.cwd();
const src = readFileSync(join(root, "scripts", "apps-script", "Pengingat.gs"), "utf-8");
const mod = { exports: {} as unknown as Mod };
new Function("module", "exports", src)(mod, mod.exports);
const m = mod.exports;

const jadwal = (JSON.parse(readFileSync(join(root, "src", "fixtures", "jadwal-fixture.json"), "utf-8")) as { rows: string[][] }).rows.map((r) => ({
  id: r[0]!, start: r[1]!, due: r[2]!, title: r[4]!, sub: r[6]!, owners: r[9]!, status: r[10] || "Belum", reminder: r[14]!,
}));
const master = JSON.parse(readFileSync(join(root, "src", "fixtures", "master-fixture.json"), "utf-8")) as {
  pegawai: string[][];
  kegiatan: string[][];
  libur: string[][];
};
const hol: Record<string, string> = {};
for (const l of master.libur) hol[String(l[0]).slice(0, 10)] = String(l[1]);
const people = master.pegawai
  .filter((p) => p[0])
  .map((p) => ({ name: p[0]!, jabatan: p[1]!, email: "(contoh)" }));
const kegiatan = master.kegiatan.map((k) => ({ name: k[0]!, code: k[1]!, group: k[2]!, description: k[3] || k[0]!, frequency: k[4]! }));

const args = process.argv.slice(2);
const bulanIdx = args.indexOf("--bulan");

if (bulanIdx >= 0) {
  const month = args[bulanIdx + 1] ?? "";
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("Format: --bulan 2027-04");
  const days = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
  let emails = 0;
  for (let d = 1; d <= days; d++) {
    const date = `${month}-${String(d).padStart(2, "0")}`;
    if (!m.isWorkday_(date, hol)) continue;
    const parts: string[] = [];
    for (const p of people) {
      const digest = m.buildDigest_(p, m.remindersFor_(jadwal, p, date, hol, kegiatan), date, "-");
      if (digest) {
        parts.push(`${p.name.split(" ")[0]}=${digest.count}`);
        emails++;
      }
    }
    console.log(`${date}  ${parts.join("  ") || "-"}`);
  }
  console.log(`\nTotal ${emails} email pada ${month} (maks. satu per orang per hari kerja).`);
} else {
  const date = args[0] ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Format: npm run preview-pengingat -- 2027-01-04");
  for (const p of people) {
    const digest = m.buildDigest_(p, m.remindersFor_(jadwal, p, date, hol, kegiatan), date, "https://timesheet-ocs-division.vercel.app");
    console.log(`\n===== ${p.name} =====`);
    console.log(digest ? `Subjek: ${digest.subject}\n\n${digest.text}` : "(tidak ada pengingat)");
  }
}
