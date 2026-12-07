/**
 * Menambah DETAIL PROGRESS dummy (kolom V) ke baris DUMMY yang sudah ada, supaya tampilan update progress
 * dengan evidence bisa dilihat. Tiap update punya 1–2 link evidence; link juga masuk ke kolom Bukti (I)
 * lewat fungsi aplikasi sendiri, jadi aturan "link harus ada di Bukti pekerjaan" tetap terpenuhi.
 *
 *   NODE_OPTIONS="--conditions=react-server" node node_modules/tsx/dist/cli.mjs scripts/data-dummy-progress.ts          -> HANYA melihat rencananya
 *   NODE_OPTIONS="--conditions=react-server" node node_modules/tsx/dist/cli.mjs scripts/data-dummy-progress.ts --tulis  -> menulis ke Input Harian
 *
 * Yang dipilih: 4 pekerjaan DUMMY berstatus Selesai terbaru milik tiap pegawai aktif yang belum punya progress.
 * Hapus lewat `scripts/data-dummy.ts --hapus` (baris DUMMY terhapus utuh, termasuk kolom V).
 * Memakai SHEETS_TRANSPORT dari .env; bila itu Google Sheet asli, data masuk ke Database yang sama dengan production.
 */
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

const PREFIX = "DUMMY";
const PER_STAFF = 4;
const ACTOR = { name: "", role: "admin", jabatan: "", mustChangePin: false } as const;

const TEXTS = [
  "Mengumpulkan data awal dari cabang",
  "Memeriksa dan merapikan data yang masuk",
  "Menyusun ringkasan sementara untuk atasan",
  "Finalisasi dan kirim hasil akhir",
];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hms = (s: number) =>
  [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, "0")).join(":");

async function main() {
  const tulis = process.argv.includes("--tulis");
  const { getTransport } = await import("../src/sheets");
  const { TAB } = await import("../src/sheets/config");
  const { readMaster } = await import("../src/data/master");
  const { readEntries, appendEvidenceLink } = await import("../src/data/entries");
  const { serializeProgress } = await import("../src/domain/progress");

  const master = await readMaster();
  const staff = master.people.filter((p) => p.active);
  const admin = master.people.find((p) => p.role === "admin") ?? staff[0]!;
  const actor = { ...ACTOR, name: admin.name, jabatan: admin.jabatan };

  const all = (await readEntries()).filter(
    (e) => e.description.startsWith(PREFIX) && e.status === "Selesai" && e.startSecs !== null && e.endSecs !== null && !e.progress.length,
  );
  const picks = staff.flatMap((p) =>
    all
      .filter((e) => e.name === p.name)
      .sort((a, b) => (a.date === b.date ? (b.startSecs ?? 0) - (a.startSecs ?? 0) : a.date < b.date ? 1 : -1))
      .slice(0, PER_STAFF),
  );
  console.log(`Mode: ${tulis ? "TULIS" : "LIHAT"}. Pekerjaan dummy terpilih: ${picks.length}.`);
  for (const e of picks) console.log(` ${e.date} ${hms(e.startSecs!).slice(0, 5)}–${hms(e.endSecs!).slice(0, 5)} ${e.name} | ${e.description}`);
  if (!tulis) return console.log("Mode LIHAT: belum ada yang ditulis. Tambahkan --tulis untuk menulis.");

  let n = 0;
  for (const [i, e] of picks.entries()) {
    const start = e.startSecs!;
    const end = e.endSecs!;
    const count = 3 + (i % 2); // 3 atau 4 update
    const pcts = count === 3 ? [30, 65, 100] : [25, 50, 80, 100];
    const list = [];
    for (let k = 0; k < count; k++) {
      const at = Math.min(end, start + Math.round(((end - start) * (k + 1)) / (count + 1)) + k * 7);
      const urls = [`https://example.com/${PREFIX}-evidence-${i + 1}-${k + 1}-a`];
      if ((i + k) % 2 === 0) urls.push(`https://drive.google.com/file/d/${PREFIX}${i + 1}${k + 1}/view`);
      const links: string[] = [];
      for (const u of urls) {
        const res = await appendEvidenceLink(actor, e.id, u);
        if (res.ok) links.push(res.value);
        await wait(1200);
      }
      list.push({ at: `${e.date} ${hms(at)}`, pct: pcts[k]!, text: `${PREFIX} ${TEXTS[k]}`, links });
    }
    await getTransport().writeRanges([{ range: `'${TAB.input}'!V${e.row}:V${e.row}`, values: [[serializeProgress(list)]] }]);
    n++;
    console.log(`OK ${e.name} ${e.date} — ${list.length} update, ${list.reduce((s, u) => s + u.links.length, 0)} evidence`);
    await wait(1200);
  }
  console.log(`Selesai: ${n} pekerjaan diberi progress + evidence.`);
}

main().catch((e) => {
  console.error(String(e).slice(0, 700));
  process.exit(1);
});
