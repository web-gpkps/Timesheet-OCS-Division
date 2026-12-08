/**
 * Aktifkan jadwal sinkron di database (pg_cron + pg_net + Vault): tick 5 menit hanya bila ada pekerjaan, plus sinkron
 * penuh harian 03:00 WIB. Alamat dan rahasia dipakai dari env; rahasia tidak dicetak.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/aktifkan-sinkron.ts https://timesheet-ocs-division.vercel.app
 */
import { loadEnvConfig } from "@next/env";
import { SupabaseTransport } from "../src/sheets/supabase-transport";

loadEnvConfig(process.cwd());

async function main(): Promise<void> {
  const base = process.argv[2]?.replace(/\/$/, "");
  if (!base?.startsWith("https://")) throw new Error("Beri alamat produksi (https://…) sebagai argumen.");
  const db = new SupabaseTransport({ url: process.env.NEXT_PUBLIC_SUPABASE_URL!, serverKey: process.env.SUPABASE_SECRET_KEY! });
  await db.call("ts_sync_enable", { p_url: `${base}/api/sync`, p_secret: process.env.SYNC_SECRET! });
  console.log("Jadwal sinkron aktif:", `${base}/api/sync`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
