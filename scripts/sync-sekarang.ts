/**
 * Jalankan satu putaran sinkronisasi dari komputer ini (Sheet asli <-> Supabase), mis. sinkron penuh sebelum cutover.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/sync-sekarang.ts [full|push]
 */
import { loadEnvConfig } from "@next/env";
import { googleCredentials } from "../src/sheets/config";
import { GoogleSheetsTransport } from "../src/sheets/google-transport";
import { SupabaseTransport } from "../src/sheets/supabase-transport";
import { runSync } from "../src/sync/run";

loadEnvConfig(process.cwd());

async function main(): Promise<void> {
  const kind = process.argv[2] === "push" ? "push" : "full";
  const db = new SupabaseTransport({ url: process.env.NEXT_PUBLIC_SUPABASE_URL!, serverKey: process.env.SUPABASE_SECRET_KEY! });
  const outcome = await runSync(db, new GoogleSheetsTransport(googleCredentials()), { kind });
  console.log(JSON.stringify(outcome, null, 1));
  process.exit(outcome.ok ? 0 : 1);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
