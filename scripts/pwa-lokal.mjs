/**
 * Uji PWA lokal (build production + service worker aktif), data contoh di memori, tanpa menyentuh Sheet/Supabase:
 *   node scripts/pwa-lokal.mjs            -> build (folder .next-pwa) lalu http://localhost:3204
 *   node scripts/pwa-lokal.mjs --lewati-build   -> hanya jalankan server dari build terakhir
 * Login: pilih nama, kata sandi demo 246810. Service worker hanya aktif di build production, karena itu skrip ini ada.
 * Android lewat USB: aktifkan "Debugging USB", lalu `adb reverse tcp:3204 tcp:3204` dan buka http://localhost:3204 di
 * Chrome HP (localhost dianggap aman, jadi PWA bisa dipasang). Lewat Wi-Fi (http://IP-laptop:3204) tampilan bisa dicek
 * tetapi tombol Pasang/service worker tidak tersedia.
 */
import { spawnSync, spawn } from "node:child_process";

const port = "3204";
const env = { ...process.env, NEXT_DIST_DIR: ".next-pwa", SHEETS_TRANSPORT: "memory", APP_URL: `http://localhost:${port}` };
const next = (args, opts = {}) => [process.execPath, ["node_modules/next/dist/bin/next", ...args], { stdio: "inherit", env, ...opts }];

if (!process.argv.includes("--lewati-build")) {
  const r = spawnSync(...next(["build"]));
  if (r.status !== 0) process.exit(r.status ?? 1);
}
const child = spawn(...next(["start", "-p", port, "-H", "0.0.0.0"]));
child.on("exit", (code) => process.exit(code ?? 0));
