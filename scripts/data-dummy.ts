/**
 * Data DUMMY untuk menguji keluaran laporan (PDF, Word, PPT, CSV). Setiap uraian diawali "DUMMY".
 * 20 pekerjaan per pegawai aktif, tersebar di hari kerja 23 Nov – 7 Des 2026, lewat fungsi aplikasi sendiri
 * (aturan tabrakan jam, nomor baris, dan Log Aktivitas ikut berlaku).
 *
 *   NODE_OPTIONS="--conditions=react-server" node node_modules/tsx/dist/cli.mjs scripts/data-dummy.ts           -> HANYA melihat rencananya
 *   NODE_OPTIONS="--conditions=react-server" node node_modules/tsx/dist/cli.mjs scripts/data-dummy.ts --tulis   -> menulis ke Input Harian
 *   NODE_OPTIONS="--conditions=react-server" node node_modules/tsx/dist/cli.mjs scripts/data-dummy.ts --hapus   -> menghapus SEMUA baris yang uraiannya diawali "DUMMY"
 *
 * Memakai SHEETS_TRANSPORT dari .env: bila itu Google Sheet asli, baris dummy masuk ke Database yang sama dengan
 * production. WAJIB dijalankan dengan --hapus sebelum deploy/push.
 */
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

const PREFIX = "DUMMY";
const PER_STAFF = 20;
const ACTOR = { name: "", role: "admin", jabatan: "", mustChangePin: false } as const;

/** Hari kerja 23 Nov – 7 Des 2026 (Senin–Jumat; tidak ada libur nasional di rentang ini). */
const DAYS = ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07"];
const TITLES = [
  "Rekap keluhan harian cabang", "Review laporan SLA mingguan", "Koordinasi tindak lanjut dengan cabang", "Validasi data survei kepuasan",
  "Update dashboard CX", "Penyusunan bahan rapat evaluasi", "Monitoring media sosial dan ulasan", "Analisis tren keluhan bulanan",
  "Cek kelengkapan dokumen audit", "Diskusi action plan perbaikan layanan", "Penyusunan laporan ke Direksi", "Pembahasan hasil coaching",
  "Rekap pencapaian KPI unit", "Verifikasi bukti tindak lanjut", "Persiapan materi pelatihan", "Evaluasi kinerja mitra layanan",
];

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clock = (secs: number) => `${String(Math.floor(secs / 3600)).padStart(2, "0")}:${String(Math.floor((secs % 3600) / 60)).padStart(2, "0")}`;

async function main() {
  const mode = process.argv.includes("--tulis") ? "tulis" : process.argv.includes("--hapus") ? "hapus" : "lihat";
  const { getTransport } = await import("../src/sheets");
  const { readMaster } = await import("../src/data/master");
  const { createManualEntry, appendEvidenceLink, deleteEntry } = await import("../src/data/entries");
  const { readEntries } = await import("../src/data/entries");
  void getTransport;

  const master = await readMaster();
  const staff = master.people.filter((p) => p.active);
  if (!staff.length) throw new Error("Tidak ada pegawai aktif.");
  const admin = master.people.find((p) => p.role === "admin") ?? staff[0]!;
  const actor = { ...ACTOR, name: admin.name, jabatan: admin.jabatan };
  const existing = (await readEntries()).filter((e) => e.description.startsWith(PREFIX));
  console.log(`Mode: ${mode.toUpperCase()}. Pegawai aktif: ${staff.map((p) => p.name).join(", ")}. Baris DUMMY yang sudah ada: ${existing.length}.`);

  if (mode === "hapus") {
    let done = 0;
    for (const e of existing) {
      const res = await deleteEntry(actor, e.id, "DUMMY hapus data uji laporan");
      if (!res.ok) console.log("Gagal hapus", e.id, JSON.stringify(res.errors));
      else done++;
      await wait(1200);
    }
    console.log(`Dihapus: ${done} dari ${existing.length}.`);
    return;
  }

  const plain = master.activities.filter((a) => !a.group.startsWith("9") && !a.group.startsWith("0"));
  const adhoc = master.activities.filter((a) => a.group.startsWith("9"));
  const holder = (adhoc.find((a) => a.code === "X04") ?? adhoc[0])?.name;
  if (!plain.length || !holder) throw new Error("Daftar kegiatan di Database belum lengkap.");

  type Plan = { name: string; date: string; start: number; end: number; activity: string; description: string; status: "Selesai" | "Tertunda"; note: string; link: string | null };
  const plans: Plan[] = [];
  staff.forEach((p, si) => {
    const slotOfDay = new Map<string, number>();
    for (let i = 0; i < PER_STAFF; i++) {
      const date = DAYS[Math.floor((i * DAYS.length) / PER_STAFF)]!;
      const slot = slotOfDay.get(date) ?? 0;
      slotOfDay.set(date, slot + 1);
      const minutes = [45, 60, 90, 120, 25, 75, 150, 40][(i + si * 3) % 8]!;
      const start = (slot === 0 ? 8 * 3600 + ((i + si) % 3) * 900 : 13 * 3600 + ((i + si) % 4) * 600);
      const isAdhoc = i % 5 === 4;
      const act = isAdhoc ? holder : plain[(i * 3 + si * 7) % plain.length]!.name;
      const nn = String(i + 1).padStart(2, "0");
      const status = i % 7 === 6 ? "Tertunda" : "Selesai";
      plans.push({
        name: p.name,
        date,
        start,
        end: start + minutes * 60,
        activity: act,
        description: `${PREFIX} ${nn} — ${TITLES[(i + si * 5) % TITLES.length]}${isAdhoc ? " (di luar agenda)" : ""}`,
        status,
        note: status === "Tertunda" ? `${PREFIX} menunggu data dari cabang` : i % 3 === 0 ? `${PREFIX} catatan uji laporan` : "",
        link: i % 4 === 0 ? `https://example.com/${PREFIX}-bukti-${si + 1}-${nn}` : null,
      });
    }
  });

  console.log(`Rencana: ${plans.length} pekerjaan (${PER_STAFF} per pegawai). Contoh:`);
  for (const pl of plans.slice(0, 4)) console.log(` ${pl.date} ${clock(pl.start)}–${clock(pl.end)} ${pl.name} | ${pl.activity} | ${pl.description} | ${pl.status}`);
  if (mode === "lihat") return console.log("Mode LIHAT: belum ada yang ditulis. Tambahkan --tulis untuk menulis.");
  if (existing.length) return console.log("Sudah ada baris DUMMY. Jalankan --hapus dulu agar tidak dobel.");

  let ok = 0;
  for (const pl of plans) {
    let res = await createManualEntry(actor, {
      date: pl.date, name: pl.name, activity: pl.activity, description: pl.description,
      start: pl.start, end: pl.end, status: pl.status, note: pl.note, reason: `${PREFIX} data uji laporan`,
    });
    if (!res.ok) {
      await wait(20_000); // kemungkinan batas kuota baca Google; ulang sekali
      res = await createManualEntry(actor, {
        date: pl.date, name: pl.name, activity: pl.activity, description: pl.description,
        start: pl.start, end: pl.end, status: pl.status, note: pl.note, reason: `${PREFIX} data uji laporan`,
      });
    }
    if (!res.ok) { console.log("GAGAL", pl.name, pl.date, JSON.stringify(res.errors)); continue; }
    ok++;
    if (pl.link) await appendEvidenceLink(actor, res.value, pl.link);
    await wait(1200);
  }
  console.log(`Selesai: ${ok} dari ${plans.length} pekerjaan DUMMY ditulis.`);
}

main().catch((e) => {
  console.error(String(e).slice(0, 700));
  process.exit(1);
});
