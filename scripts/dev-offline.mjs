/**
 * Dev server MODE OFFLINE (data contoh di memori, tanpa menyentuh Google Sheet/Drive):
 *   node scripts/dev-offline.mjs   -> http://localhost:3202
 * Login: pilih nama, kata sandi demo 246810. Membaca src/fixtures/*.json (hanya lokal).
 */
import { createRequire } from "node:module";

process.env.SHEETS_TRANSPORT = "memory";
process.env.APP_URL = "http://localhost:3202";
process.argv = [process.argv[0], "next", "dev", "-p", "3202"];
createRequire(import.meta.url)("../node_modules/next/dist/bin/next");
