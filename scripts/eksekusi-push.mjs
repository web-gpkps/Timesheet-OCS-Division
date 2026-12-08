/**
 * EKSEKUSI PUSH: satu perintah aman untuk commit dan push.
 *
 *   node scripts/eksekusi-push.mjs                      # periksa saja (tidak mengubah apa pun)
 *   node scripts/eksekusi-push.mjs --jalan --pesan "..." # periksa, commit, lalu push ke main
 *
 * Aturan (dari keputusan pemilik proyek):
 *  - Hanya berkas yang aman yang ikut commit. Terlarang: .env*, seluruh folder docs/, data/, .vercel/, .claude/,
 *    semua .md selain README.md, semua .json selain konfigurasi proyek, kunci/sertifikat, log, skrip uji sementara (_*).
 *  - Isi setiap berkas yang akan ikut commit dipindai: kunci/token/rahasia, hash sandi, nilai yang sama persis dengan
 *    isi .env, dan alamat email asli (bukan email.com|your-project.iam.gserviceaccount.com|contoh/placeholder). Satu temuan = SEMUA dibatalkan, tidak ada yang di-push.
 *  - Berkas yang tidak lolos tidak pernah di-add. Berkas yang ditandai skip-worktree tidak ikut.
 *  - Push memakai token akun GitHub web-gpkps sekali pakai (tidak disimpan, tidak dicetak).
 */
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, statSync } from "node:fs";

const args = process.argv.slice(2);
const pushSaja = args.includes("--push-saja"); // push commit yang sudah ada (tetap dipindai lebih dulu)
const tanpaPush = args.includes("--tanpa-push"); // commit lokal saja
const jalan = args.includes("--jalan") || tanpaPush;
const pesanIdx = args.indexOf("--pesan");
const pesan = pesanIdx >= 0 ? args[pesanIdx + 1] : "";
const cabangTujuan = args.includes("--cabang") ? args[args.indexOf("--cabang") + 1] : "main";
const AKUN_PUSH = "web-gpkps";

const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).replace(/\r/g, "");

// ── 1. Daftar berkas terlarang menurut jalur ─────────────────────────────────────────────────────────────
const JALUR_TERLARANG = [
  [/(^|\/)\.env(\.|$)(?!example$)/, "berkas .env"],
  [/^docs\//, "folder docs/"],
  [/^data\//, "folder data/"],
  [/^secrets?\//, "folder secrets"],
  [/^\.vercel\//, ".vercel/"],
  [/^\.claude\//, ".claude/"],
  [/^supabase\/\.(temp|branches)\//, "supabase/.temp"],
  [/(^|\/)node_modules\//, "node_modules"],
  [/^\.next\//, ".next"],
  [/\.(pem|key|p12|pfx|crt)$/i, "kunci/sertifikat"],
  [/(^|\/)(service-account|client_secret|credentials)[^/]*\.json$/i, "kredensial"],
  [/\.log$/i, "log"],
  [/\.xlsx?$/i, "workbook"],
  [/(^|\/)pin-awal[^/]*\.txt$/i, "pin awal"],
  [/(^|\/)(akun|rahasia|sandi|password)[^/]*\.(txt|csv)$/i, "daftar akun/rahasia"],
  [/(^|\/)_[^/]+$/, "berkas sementara (_*)"],
  [/\.tsbuildinfo$/i, "cache build"],
  [/\.md$/i, "dokumen .md (hanya README.md)"],
  [/\.json$/i, "berkas .json (hanya konfigurasi proyek)"],
  // Skrip operasi sekali jalan yang menyentuh akun/sandi nyata atau berkas rahasia di docs/: hanya untuk komputer ini.
  [/^scripts\/(verify-supabase-auth|buat-akun-supabase|isi-sandi-lama)\.ts$/, "skrip akun/sandi nyata (lokal saja)"],
  [/^src\/fixtures\//, "fixture data pegawai (lokal saja)"],
];
const DIIZINKAN_KHUSUS = new Set(["README.md", "package.json", "package-lock.json", "tsconfig.json", "vercel.json", ".env.example"]);

function terlarang(path) {
  if (DIIZINKAN_KHUSUS.has(path)) return null;
  for (const [pola, alasan] of JALUR_TERLARANG) if (pola.test(path)) return alasan;
  return null;
}

// ── 2. Pemindai isi ──────────────────────────────────────────────────────────────────────────────────────
const POLA_RAHASIA = [
  [/sb_secret_[A-Za-z0-9_-]{10,}/, "kunci rahasia Supabase"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----(\n|\s)*[A-Za-z0-9+\/=]{40,}/, "private key"],
  [/\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/, "token JWT"],
  [/\bs1\$[A-Za-z0-9_-]{16,}\$[A-Za-z0-9_-]{20,}/, "hash kata sandi"],
  [/AIza[0-9A-Za-z_-]{35}/, "kunci API Google"],
  [/GOCSPX-[A-Za-z0-9_-]{10,}/, "client secret Google"],
  [/\bya29\.[A-Za-z0-9_-]{20,}/, "access token Google"],
  [/\b1\/\/0[A-Za-z0-9_-]{30,}/, "refresh token Google"],
  [/\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}/, "token GitHub"],
  [/github_pat_[A-Za-z0-9_]{30,}/, "token GitHub"],
  [/\bvcp_[A-Za-z0-9]{20,}/, "token Vercel"],
  [/\bsbp_[a-f0-9]{30,}/, "token akses Supabase"],
  [/postgres(ql)?:\/\/[^\s:@]+:[^\s@]{4,}@/, "URL database dengan sandi"],
  // Disusun dari potongan supaya skrip ini tidak menandai dirinya sendiri.
  [new RegExp(["akun-", "sementara|rahasia-", "ping|sandi-", "sementara"].join(""), "i"), "merujuk berkas rahasia di docs/"],
  [/(SESSION_SECRET|SYNC_SECRET|SYNC_PING_SECRET|SUPABASE_SECRET_KEY|SUPABASE_DB_PASSWORD|GOOGLE_PRIVATE_KEY)\s*[=:]\s*["']?[A-Za-z0-9+/_=-]{16,}/, "rahasia terisi"],
];
const EMAIL_AMAN = /(@(example\.(com|org|invalid)|email\.com|your-project\.iam\.gserviceaccount\.com|contoh\.id|ocs\.timesheet\.internal|users\.noreply\.github\.com|noreply\.github\.com|anthropic\.com)$|^noreply@|^isi-)/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

function nilaiEnv() {
  if (!existsSync(".env")) return [];
  const out = new Set();
  for (const baris of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(baris);
    if (!m) continue;
    const v = m[2].trim().replace(/^["']|["']$/g, "");
    // Nilai pendek/umum (true, localhost, URL tanpa rahasia) bukan rahasia.
    if (v.length >= 16 && !/^https?:\/\/(localhost|127\.)/.test(v)) out.add(v);
    if (m[1] === "GOOGLE_PRIVATE_KEY") for (const bagian of v.split("\\n")) if (bagian.length >= 24 && !/^-----(BEGIN|END)/.test(bagian)) out.add(bagian);
  }
  // Pengenal infrastruktur yang hanya ada di komputer ini: id proyek Vercel, ref proyek Supabase, dan daftar kata
  // rahasia tambahan milik pemilik (docs/daftar-kata-rahasia.txt, satu per baris; folder docs tidak pernah ikut).
  const tambah = (v) => { if (v && String(v).length >= 8) out.add(String(v)); };
  try { const p = JSON.parse(readFileSync(".vercel/project.json", "utf8")); tambah(p.projectId); tambah(p.orgId); } catch { /* tidak ada */ }
  try { tambah(readFileSync("supabase/.temp/project-ref", "utf8").trim()); } catch { /* tidak ada */ }
  try { for (const k of readFileSync("docs/daftar-kata-rahasia.txt", "utf8").split(/\r?\n/)) tambah(k.trim()); } catch { /* tidak ada */ }
  return [...out];
}

function pindai(path, isi, rahasiaEnv) {
  const temuan = [];
  for (const [pola, nama] of POLA_RAHASIA) if (pola.test(isi)) temuan.push(nama);
  for (const nilai of rahasiaEnv) if (isi.includes(nilai)) temuan.push("nilai yang sama dengan isi .env");
  const emailAsli = new Set();
  if (path !== "package-lock.json") for (const e of isi.match(EMAIL) ?? []) if (!EMAIL_AMAN.test(e)) emailAsli.add(e);
  if (emailAsli.size) temuan.push(`email asli: ${[...emailAsli].slice(0, 3).join(", ")}`);
  return [...new Set(temuan)];
}

function adalahTeks(buf) {
  return !buf.subarray(0, 4000).includes(0);
}

// ── 3. Kumpulkan kandidat ────────────────────────────────────────────────────────────────────────────────
const audit = args.includes("--audit"); // pindai SEMUA berkas ter-track + belum ter-track (bukan hanya yang berubah)
const status = audit
  ? [...git("ls-files", "-z", "-v").split("\0").filter((l) => !l.startsWith("S ")).map((l) => l.slice(2)),...git("ls-files", "-z", "--others", "--exclude-standard").split("\0")].filter(Boolean).map((p) => `   ${p}`)
  : pushSaja
  ?git("diff", "--name-only", "-z", `origin/${cabangTujuan}..HEAD`).split("\0").filter(Boolean).map((p) => `   ${p}`)
  : git("status", "--porcelain=v1", "-z", "--untracked-files=all").split("\0").filter(Boolean);
const kandidat = []; // { path, hapus }
for (const entri of status) {
  const kode = entri.slice(0, 2);
  const path = entri.slice(3);
  if (kode.includes("R") || kode.includes("C")) continue; // nama lama menyusul sebagai entri berikutnya
  kandidat.push({ path, hapus: kode.includes("D") });
}
// Entri nama-lama dari rename ikut terbawa sebagai entri tanpa kode valid; saring yang tidak berupa jalur nyata.
const unik = new Map(kandidat.map((k) => [k.path, k]));

const rahasiaEnv = nilaiEnv();
const boleh = [];
const ditolakJalur = [];
const temuanIsi = [];
for (const { path, hapus } of unik.values()) {
  const alasan = terlarang(path);
  if (alasan) {
    // Penghapusan berkas yang memang terlarang tapi terlanjur ter-track tetap harus dikabarkan.
    ditolakJalur.push(`${path}  (${alasan})`);
    continue;
  }
  if (hapus) {
    boleh.push({ path, hapus });
    continue;
  }
  if (!existsSync(path) || statSync(path).isDirectory()) continue;
  const buf = readFileSync(path);
  if (buf.length > 5 * 1024 * 1024) {
    temuanIsi.push(`${path}: berkas > 5 MB`);
    continue;
  }
  if (adalahTeks(buf)) {
    const t = pindai(path, buf.toString("utf8"), rahasiaEnv);
    if (t.length) {
      temuanIsi.push(`${path}: ${t.join("; ")}`);
      continue;
    }
  }
  boleh.push({ path, hapus });
}

// Berkas terlarang yang sudah terlanjur ter-track di repo: peringatan keras.
const terlanjur = git("ls-files").split("\n").filter(Boolean).filter((p) => terlarang(p));

// ── 4. Laporan ───────────────────────────────────────────────────────────────────────────────────────────
console.log(`Berkas yang AKAN ikut commit (${boleh.length}):`);
for (const b of boleh) console.log(`  ${b.hapus ? "-" : "+"} ${b.path}`);
if (ditolakJalur.length) {
  console.log(`\nDITAHAN (jalur terlarang, tidak ikut):`);
  for (const d of ditolakJalur) console.log(`  x ${d}`);
}
if (terlanjur.length) {
  console.log(`\nPERINGATAN: berkas terlarang sudah ter-track di repo:`);
  for (const t of terlanjur) console.log(`  ! ${t}`);
}
if (temuanIsi.length) {
  console.log(`\nDIBATALKAN: isi berkas mengandung data rahasia/pribadi:`);
  for (const t of temuanIsi) console.log(`  ! ${t}`);
  console.log(`\nTidak ada yang di-add, di-commit, atau di-push.`);
  process.exit(2);
}
if (terlanjur.length) process.exit(2);
if (boleh.length === 0 && !pushSaja) {
  console.log("\nTidak ada perubahan untuk di-commit.");
  process.exit(0);
}
if (!jalan && !pushSaja) {
  console.log(`\nPemeriksaan lulus. (Mode periksa: tidak ada yang diubah. Tambahkan --jalan --pesan "..." untuk commit + push.)`);
  process.exit(0);
}
if (!pushSaja && !pesan.trim()) {
  console.error("\nPesan commit wajib (--pesan \"...\").");
  process.exit(1);
}

// ── 5. Commit hanya berkas yang lulus ────────────────────────────────────────────────────────────────────
if (!pushSaja) {
  git("reset", "-q"); // kosongkan staging dulu: yang masuk HANYA daftar di atas
  git("add", "-A", "--", ...boleh.map((b) => b.path));
  const staged = git("diff", "--cached", "--name-only", "-z").split("\0").filter(Boolean);
  const lolos = new Set(boleh.map((b) => b.path));
  const asing = staged.filter((p) => !lolos.has(p) || terlarang(p));
  if (asing.length) {
    git("reset", "-q");
    console.error(`DIBATALKAN: ada berkas tak terduga di staging: ${asing.join(", ")}`);
    process.exit(2);
  }
  git("commit", "-q", "-m", pesan);
  console.log(`\nCommit ${git("rev-parse", "--short", "HEAD").trim()} dibuat (${staged.length} berkas).`);
}
const sha = git("rev-parse", "--short", "HEAD").trim();
if (tanpaPush) {
  console.log("Mode --tanpa-push: commit hanya lokal. Untuk mengirim: node scripts/eksekusi-push.mjs --push-saja");
  process.exit(0);
}

// ── 6. Push dengan token sekali pakai ────────────────────────────────────────────────────────────────────
const cabang = git("branch", "--show-current").trim();
let token;
try {
  token = execFileSync("gh", ["auth", "token", "--user", AKUN_PUSH], { encoding: "utf8" }).trim();
} catch {
  console.error(`Tidak bisa mengambil token akun ${AKUN_PUSH}. Commit sudah dibuat lokal (${sha}), belum di-push.`);
  process.exit(3);
}
const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
try {
  git("-c", `http.https://github.com/.extraheader=Authorization: Basic ${basic}`, "push", "origin", `${cabang}:${cabangTujuan}`);
  console.log(`Push berhasil: ${cabang} -> origin/${cabangTujuan} (${sha}).`);
} catch (e) {
  const keluaran = String(e.stderr ?? e.message ?? e).replaceAll(token, "***").replaceAll(basic, "***");
  console.error(`Push GAGAL (commit ${sha} tetap ada lokal):\n${keluaran.slice(0, 600)}`);
  process.exit(4);
}
