// Dev server offline: data di memori (src/fixtures/master-fixture.json), tidak menyentuh Google Sheet/Drive.
// Semua akun memakai PIN demo 246810 (OFFLINE_DEMO_PIN). Env proses menang atas .env, jadi .env tidak perlu diubah.
import { spawn } from "node:child_process";

const args = process.argv.slice(2);
const flag = args.findIndex((a) => a === "-p" || a === "--port");
const inline = args.find((a) => a.startsWith("--port="));
const port = (flag >= 0 ? args[flag + 1] : inline?.slice(7)) || process.env.PORT || "3000";

const rest = args.filter((a, i) => !(flag >= 0 && (i === flag || i === flag + 1)) && !a.startsWith("--port="));

const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", port, ...rest], {
  stdio: "inherit",
  // APP_URL ikut port yang dipakai: pemeriksaan asal upload (sameOrigin) membandingkannya dengan Origin browser.
  env: { ...process.env, SHEETS_TRANSPORT: "memory", APP_URL: `http://localhost:${port}` },
});
child.on("exit", (code) => process.exit(code ?? 0));
