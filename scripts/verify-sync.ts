/**
 * Uji mesin sinkronisasi terhadap Supabase nyata, dengan Sheet PALSU (transport memori) dan tab sementara "__sync".
 * Tidak menyentuh Google Sheet asli.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/verify-sync.ts
 */
import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import type { MirrorTab } from "../src/sheets/mirror-map";
import { MemorySheetsTransport } from "../src/sheets/memory-transport";
import { SupabaseTransport } from "../src/sheets/supabase-transport";
import { MassChangeError, reconcileRows, reconcileTab, SheetSide } from "../src/sync/engine";

loadEnvConfig(process.cwd());

const TAB: MirrorTab = { tab: "__sync", mode: "dua-arah", importRange: "A1:E60", formulaCols: [[3, 3]], firstRow: 2 };
let failures = 0;
const check = (name: string, ok: boolean, extra = ""): void => {
  console.log(`${ok ? "OK   " : "GAGAL"} ${name}${extra ? ` — ${extra}` : ""}`);
  if (!ok) failures++;
};

async function main(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const secret = process.env.SUPABASE_SECRET_KEY!;
  const db = new SupabaseTransport({ url, serverKey: secret });
  const fakeSheet = new MemorySheetsTransport({});
  const sheet = new SheetSide(fakeSheet);
  const rangeOf = (r1: number, r2: number) => `'${TAB.tab}'!A${r1}:E${r2}`;

  // 1. Awal: header + 3 baris, sama di kedua sisi; kolom C (rumus) hanya ada di Sheet.
  const seed = [["Nama", "Nilai", "Rumus", "Catatan", "ID"], ["Ana", 10, "", "a", "i1"], ["Budi", 20, "", "b", "i2"], ["Cici", 30, "", "c", "i3"]];
  await db.writeRanges([{ range: `'${TAB.tab}'!A1`, values: seed }]);
  await fakeSheet.writeRanges([{ range: `'${TAB.tab}'!A1`, values: seed.map((r, i) => (i === 0 ? r : [r[0]!, r[1]!, `=RUMUS(${i})`, r[3]!, r[4]!])) }]);
  let stats = await reconcileRows(db, sheet, TAB, [1, 2, 3, 4]);
  check("awal: baris sama diadopsi tanpa tulis", stats.adopted === 4 && stats.fromSheet === 0 && stats.toSheet === 0, JSON.stringify(stats));
  stats = await reconcileRows(db, sheet, TAB, [1, 2, 3, 4]);
  check("putaran kedua: tidak ada pekerjaan", stats.adopted === 0 && stats.fromSheet === 0 && stats.toSheet === 0, JSON.stringify(stats));

  // 2. Edit di Sheet -> masuk ke Supabase.
  await fakeSheet.writeRanges([{ range: `'${TAB.tab}'!B3`, values: [[99]] }]);
  stats = await reconcileRows(db, sheet, TAB, [3]);
  const afterEdit = await new SupabaseTransport({ url, serverKey: secret }).readRange(rangeOf(3, 3));
  check("edit Sheet masuk ke Supabase", stats.fromSheet === 1 && afterEdit[0]?.[1] === 99, JSON.stringify(afterEdit));
  const pendingAfterImport = await db.call<unknown[]>("ts_pending", { p_tab: TAB.tab, p_limit: 50 });
  check("hasil impor tidak ditandai pending (tidak dikirim balik)", pendingAfterImport.length === 0);

  // 3. Edit di aplikasi (transport) -> dikirim ke Sheet; kolom rumus Sheet tidak tersentuh.
  await db.writeRanges([{ range: `'${TAB.tab}'!D4`, values: [["diubah aplikasi"]] }]);
  const pending = await db.call<[number][]>("ts_pending", { p_tab: TAB.tab, p_limit: 50 });
  check("tulisan aplikasi ditandai pending", pending.length === 1 && pending[0]![0] === 4);
  stats = await reconcileRows(db, sheet, TAB, pending.map((p) => p[0]));
  const sheetRow4 = await fakeSheet.readRange(rangeOf(4, 4));
  check("perubahan aplikasi sampai ke Sheet", stats.toSheet === 1 && sheetRow4[0]?.[3] === "diubah aplikasi", JSON.stringify(sheetRow4));
  check("rumus Sheet (kolom C) tetap utuh", sheetRow4[0]?.[2] === "=RUMUS(3)", String(sheetRow4[0]?.[2]));
  check("pending bersih setelah dikirim", (await db.call<unknown[]>("ts_pending", { p_tab: TAB.tab, p_limit: 50 })).length === 0);

  // 4. Edit kolom rumus di Sheet tidak dianggap perubahan data.
  await fakeSheet.writeRanges([{ range: `'${TAB.tab}'!C2`, values: [["=RUMUS-BARU"]] }]);
  stats = await reconcileRows(db, sheet, TAB, [2]);
  check("edit kolom rumus diabaikan", stats.fromSheet === 0 && stats.toSheet === 0 && stats.conflicts === 0, JSON.stringify(stats));

  // 5. Konflik: dua sisi mengubah baris yang sama -> Supabase menang, konflik dicatat.
  await fakeSheet.writeRanges([{ range: `'${TAB.tab}'!B2`, values: [["dari sheet"]] }]);
  await db.writeRanges([{ range: `'${TAB.tab}'!B2`, values: [["dari aplikasi"]] }]);
  stats = await reconcileRows(db, sheet, TAB, [2]);
  const sheetRow2 = await fakeSheet.readRange(rangeOf(2, 2));
  check("konflik: Supabase menang", stats.conflicts === 1 && sheetRow2[0]?.[1] === "dari aplikasi", JSON.stringify(sheetRow2));

  // 6. Baris hapus di Sheet (dikosongkan) masuk sebagai kosong.
  await fakeSheet.clearRanges([`'${TAB.tab}'!A4:E4`]);
  stats = await reconcileRows(db, sheet, TAB, [4]);
  const afterClear = await new SupabaseTransport({ url, serverKey: secret }).readRange(rangeOf(4, 4));
  check("baris dikosongkan di Sheet ikut kosong di Supabase", stats.fromSheet === 1 && (afterClear[0] ?? []).length === 0, JSON.stringify(afterClear));

  // 7. Penjaga perubahan massal pada rekonsiliasi penuh.
  const many = Array.from({ length: 50 }, (_, i) => [`N${i}`, i, "", "x", `id${i}`]);
  await db.writeRanges([{ range: `'${TAB.tab}'!A5`, values: many.slice(0, 50) }]);
  await fakeSheet.writeRanges([{ range: `'${TAB.tab}'!A5`, values: many.slice(0, 50) }]);
  await reconcileTab(db, sheet, TAB, (tab) => db.readRange(`'${tab}'!A1:E60`));
  await fakeSheet.writeRanges([{ range: `'${TAB.tab}'!B5`, values: many.map((_, i) => [`ubah${i}`]) }]);
  let blocked = false;
  try {
    await reconcileTab(db, sheet, TAB, (tab) => db.readRange(`'${tab}'!A1:E60`));
  } catch (error) {
    blocked = error instanceof MassChangeError;
  }
  check("perubahan massal (50 baris) dihentikan tanpa menulis", blocked);

  // 7b. Tanpa dasar (belum pernah selaras) dan bukan pending: Sheet menang (masa peralihan aman).
  await db.call("ts_import", { p_tab: TAB.tab, p_rows: [{ row: 58, cells: ["Lama", 1], hash: null }] });
  await fakeSheet.writeRanges([{ range: `'${TAB.tab}'!A58:B58`, values: [["Dari Sheet", 2]] }]);
  stats = await reconcileRows(db, sheet, TAB, [58]);
  const row58 = await new SupabaseTransport({ url, serverKey: secret }).readRange(rangeOf(58, 58));
  check("tanpa dasar & tidak pending: Sheet menang (tidak menimpa Sheet)", stats.fromSheet === 1 && stats.toSheet === 0 && row58[0]?.[0] === "Dari Sheet", JSON.stringify(row58));

  // 8. Kunci sinkron, jeda, backoff.
  const t1 = randomUUID();
  const first = await db.call<unknown>("ts_sync_acquire", { p_token: t1, p_kind: "push", p_min_gap_seconds: 60, p_daily_cap: 1500 });
  const second = await db.call<unknown>("ts_sync_acquire", { p_token: randomUUID(), p_kind: "hint", p_min_gap_seconds: 5, p_daily_cap: 1500 });
  check("kunci sinkron diberikan lalu ditahan", !!first && second === null);
  await db.call("ts_sync_finish", { p_token: t1, p_error: "uji gagal", p_retry_after_seconds: 0 });
  const blockedByBackoff = await db.call<unknown>("ts_sync_acquire", { p_token: randomUUID(), p_kind: "hint", p_min_gap_seconds: 5, p_daily_cap: 1500 });
  check("setelah gagal: backoff menolak jalan lagi", blockedByBackoff === null);

  // Bersihkan: hapus tab uji, kembalikan keadaan sinkron.
  await fetch(`${url}/rest/v1/sheet_tab?tab=eq.${encodeURIComponent(TAB.tab)}`, { method: "DELETE", headers: { apikey: secret } });
  await fetch(`${url}/rest/v1/sync_conflict?tab=eq.${encodeURIComponent(TAB.tab)}`, { method: "DELETE", headers: { apikey: secret } });
  await fetch(`${url}/rest/v1/sync_state?id=eq.true`, {
    method: "PATCH",
    headers: { apikey: secret, "Content-Type": "application/json" },
    body: JSON.stringify({ failures: 0, last_error: null, next_run_at: new Date().toISOString(), lease_token: null, lease_until: null, runs_today: 0 }),
  });

  console.log(failures === 0 ? "\nSemua pemeriksaan lulus." : `\n${failures} pemeriksaan gagal.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
