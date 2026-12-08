// Dev server dengan penyimpanan Supabase (project timesheet-ocs-division) + login Supabase Auth.
// Env proses menang atas .env, jadi .env (yang masih memuat kunci Google) tidak perlu diubah.
import { spawn } from "node:child_process";

const args = process.argv.slice(2);
const flag = args.findIndex((a) => a === "-p" || a === "--port");
const inline = args.find((a) => a.startsWith("--port="));
const port = (flag >= 0 ? args[flag + 1] : inline?.slice(7)) || process.env.PORT || "3203";

const rest = args.filter((a, i) => !(flag >= 0 && (i === flag || i === flag + 1)) && !a.startsWith("--port="));

const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", port, ...rest], {
  stdio: "inherit",
  env: { ...process.env, SHEETS_TRANSPORT: "supabase", APP_URL: `http://localhost:${port}` },
});
child.on("exit", (code) => process.exit(code ?? 0));
