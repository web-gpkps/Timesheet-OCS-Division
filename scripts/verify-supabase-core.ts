/**
 * Uji inti Supabase terhadap project nyata, memakai tab sementara "__verifikasi" yang dihapus lagi di akhir.
 * Memeriksa: tulis/baca/tambah/kosongkan sama seperti transport memori, hemat unduhan (rev), dan bahwa
 * kunci publik (anon) tidak bisa membaca apa pun.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/verify-supabase-core.ts
 */
import { loadEnvConfig } from "@next/env";
import { SupabaseTransport } from "../src/sheets/supabase-transport";
import { MemorySheetsTransport } from "../src/sheets/memory-transport";

loadEnvConfig(process.cwd());

const TAB = "__verifikasi";
let failures = 0;
const check = (name: string, ok: boolean, extra = ""): void => {
  console.log(`${ok ? "OK  " : "GAGAL"} ${name}${extra ? ` — ${extra}` : ""}`);
  if (!ok) failures++;
};
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

async function main(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const secret = process.env.SUPABASE_SECRET_KEY!;
  const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

  let requests = 0;
  let bytes = 0;
  const counting: typeof fetch = async (input, init) => {
    requests++;
    const response = await fetch(input, init);
    bytes += (await response.clone().text()).length;
    return response;
  };
  const db = new SupabaseTransport({ url, serverKey: secret, fetchImpl: counting });
  const mem = new MemorySheetsTransport({});

  // 1. Operasi yang sama pada Supabase dan transport memori harus menghasilkan pembacaan identik.
  const steps: ((t: typeof db | typeof mem) => Promise<void>)[] = [
    (t) => t.writeRanges([{ range: `${TAB}!A1:C1`, values: [["Tanggal", "Nama", "Status"]] }]),
    (t) => t.writeRanges([{ range: `${TAB}!A5:C6`, values: [[46391, "Ana", "Selesai"], [46392, "Budi", ""]] }]),
    (t) => t.writeRanges([{ range: `${TAB}!E5`, values: [["x"]] }]),
    (t) => t.appendRows(TAB, [[46400, "Cici", "Proses"], ["", "", ""]]),
    (t) => t.clearRanges([`${TAB}!B5:C6`]),
    (t) => t.writeRanges([{ range: `${TAB}!A20:B20`, values: [[1, 2]] }]),
  ];
  for (const step of steps) {
    await step(db);
    await step(mem);
  }
  for (const range of [`${TAB}!A1:Z`, `${TAB}!A5:C30`, `${TAB}!B5:B8`, `${TAB}!E1:E`]) {
    check(`baca ${range} identik dengan memori`, same(await db.readRange(range), await mem.readRange(range)));
  }

  // 2. Instance baru (cold start) harus membaca hal yang sama dari database.
  const cold = new SupabaseTransport({ url, serverKey: secret });
  check("instance baru membaca data yang sama", same(await cold.readRange(`${TAB}!A1:Z`), await mem.readRange(`${TAB}!A1:Z`)));

  // 3. Tidak ada unduhan ulang bila tidak ada perubahan.
  requests = 0;
  bytes = 0;
  await db.readRange(`${TAB}!A1:Z`);
  await db.readRange(`${TAB}!A1:Z`);
  check("dua baca tanpa perubahan = dua pengecekan rev kecil", requests === 2 && bytes < 400, `${requests} request, ${bytes} byte`);

  // 4. Penulis lain: salinan lokal harus ikut memperbarui.
  await cold.writeRanges([{ range: `${TAB}!A50`, values: [["dari instance lain"]] }]);
  const seen = await db.readRange(`${TAB}!A50:A50`);
  check("perubahan dari instance lain terlihat", same(seen, [["dari instance lain"]]));

  // 4b. Perubahan satu baris pada tab besar hanya mengunduh baris itu (delta), bukan seluruh tab.
  const bulk = Array.from({ length: 400 }, (_, i) => [`Nama ${i}`, i, "Selesai", "uraian panjang uraian panjang uraian panjang"]);
  await cold.writeRanges([{ range: `${TAB}!A100`, values: bulk }]);
  await db.readRange(`${TAB}!A1:Z`); // salinan penuh
  bytes = 0;
  await cold.writeRanges([{ range: `${TAB}!B150`, values: [["diubah"]] }]);
  const delta = await db.readRange(`${TAB}!B150:B150`);
  check("perubahan satu baris di tab 400 baris: unduhan delta kecil", delta[0]?.[0] === "diubah" && bytes < 1500, `${bytes} byte`);
  await cold.clearRanges([`${TAB}!A200:D200`]);
  const afterClear = await db.readRange(`${TAB}!A200:D200`);
  check("baris dikosongkan terlihat lewat delta", (afterClear[0] ?? []).length === 0);
  const tail = await db.tail(TAB, 3);
  check("tail mengembalikan baris terakhir (terbaru dulu)", tail.length === 3 && tail[0]![0] === "Nama 399", JSON.stringify(tail[0]));

  // 5. Kunci publik (anon/publishable) tidak boleh bisa apa-apa.
  const headers = { apikey: publishable, "Content-Type": "application/json" };
  const direct = await fetch(`${url}/rest/v1/sheet_row?select=*`, { headers });
  const rpc = await fetch(`${url}/rest/v1/rpc/ts_read`, { method: "POST", headers, body: JSON.stringify({ p_tab: TAB }) });
  const rpcApply = await fetch(`${url}/rest/v1/rpc/ts_apply`, { method: "POST", headers, body: JSON.stringify({ p_ops: [] }) });
  const directBody = await direct.text();
  check("anon tidak bisa SELECT tabel", direct.status >= 400 || directBody === "[]", `status ${direct.status}`);
  check("anon tidak bisa ts_read", rpc.status >= 400, `status ${rpc.status}`);
  check("anon tidak bisa ts_apply", rpcApply.status >= 400, `status ${rpcApply.status}`);

  // 6. Bersihkan.
  await fetch(`${url}/rest/v1/sheet_tab?tab=eq.${encodeURIComponent(TAB)}`, {
    method: "DELETE",
    headers: { apikey: secret, "Content-Type": "application/json" },
  });
  const after = await new SupabaseTransport({ url, serverKey: secret }).readRange(`${TAB}!A1:Z`);
  check("tab sementara terhapus", after.length === 0);

  console.log(failures === 0 ? "\nSemua pemeriksaan lulus." : `\n${failures} pemeriksaan gagal.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
