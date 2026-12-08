/**
 * Penjaga lockdown: gagal bila ada tabel public tanpa RLS, atau tabel/fungsi yang bisa disentuh anon/authenticated.
 * Lalu mencoba langsung dengan kunci publik (anon) bahwa semuanya tertutup.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/verify-lockdown.ts
 */
import { loadEnvConfig } from "@next/env";
import { SupabaseTransport } from "../src/sheets/supabase-transport";

loadEnvConfig(process.cwd());
let failures = 0;
const check = (name: string, ok: boolean, extra = ""): void => {
  console.log(`${ok ? "OK   " : "GAGAL"} ${name}${extra ? ` — ${extra}` : ""}`);
  if (!ok) failures++;
};

async function main(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const db = new SupabaseTransport({ url, serverKey: process.env.SUPABASE_SECRET_KEY! });
  const violations = await db.call<string[]>("ts_lockdown_report", {});
  check("tidak ada pelanggaran lockdown di skema public", violations.length === 0, violations.join("; "));

  const anon = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
  const headers = { apikey: anon, "Content-Type": "application/json" };
  const tables = ["sheet_tab", "sheet_row", "profiles", "sync_state", "sync_conflict"];
  for (const table of tables) {
    const r = await fetch(`${url}/rest/v1/${table}?select=*&limit=1`, { headers });
    const body = r.ok ? ((await r.json()) as unknown[]) : [];
    check(`anon tidak bisa membaca ${table}`, !r.ok || body.length === 0, `status ${r.status}`);
  }
  for (const fn of ["ts_read", "ts_apply", "ts_accounts", "ts_legacy_hash", "ts_sync_acquire", "ts_lockdown_report", "ts_ping"]) {
    const r = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: "POST", headers, body: "{}" });
    check(`anon tidak bisa menjalankan ${fn}`, r.status === 401 || r.status === 403 || r.status === 404, `status ${r.status}`);
  }
  const signup = await fetch(`${url}/auth/v1/signup`, {
    method: "POST",
    headers,
    body: JSON.stringify({ email: "uji-daftar@example.invalid", password: "TidakBoleh123" }),
  });
  check("pendaftaran mandiri ditolak", !signup.ok, `status ${signup.status}`);

  console.log(failures === 0 ? "\nSemua pemeriksaan lulus." : `\n${failures} pemeriksaan gagal.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
