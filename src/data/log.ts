import "server-only";

import type { LogLine } from "@/domain/types";
import { jakartaNow } from "@/lib/time";
import { getSupabaseTransport, getTransport, runInBackground } from "@/sheets";
import { TAB } from "@/sheets/config";
import { PAGE_READ } from "@/sheets/transport";

/** `2027-01-04 08:30:12` in WIB. */
export function stamp(epoch: number = Date.now()): string {
  const { date, secs } = jakartaNow(epoch);
  const h = String(Math.floor(secs / 3600)).padStart(2, "0");
  const m = String(Math.floor((secs % 3600) / 60)).padStart(2, "0");
  const s = String(secs % 60).padStart(2, "0");
  return `${date} ${h}:${m}:${s}`;
}

/**
 * Append-only audit trail: who did what, when. A failed log write never blocks the
 * action it describes, but it is reported to the server log so it is not silent.
 * Penulisan berangkat seketika dan dititipkan ke `after`, jadi respons aksi tidak menunggu
 * satu putaran tulis lagi ke Google (fungsi tetap hidup sampai selesai).
 * Catatan: dua kejadian dari satu aksi berangkat bersamaan, jadi urutan baris di sheet tidak dijamin
 * (stempel waktunya tetap benar). Tidak diserialkan agar satu tulis yang macet tidak menahan log lain.
 */
export async function logAction(
  user: string,
  action: string,
  target: string,
  detail: string,
): Promise<void> {
  const report = (error: unknown) => console.error("Gagal menulis Log Aktivitas", error);
  try {
    runInBackground(
      getTransport()
        .appendRows(TAB.log, [[stamp(), user, action, target, detail.slice(0, 900)]])
        .catch(report),
    );
  } catch (error) {
    report(error);
  }
}

export async function readLog(limit = 150): Promise<LogLine[]> {
  // Supabase: hanya baris terakhir yang diunduh (Log terus tumbuh).
  const db = getSupabaseTransport();
  const rows = db
    ? await db.tail(TAB.log, limit)
    : (await getTransport().readRange(`'${TAB.log}'!A2:E`, PAGE_READ)).slice(-limit).reverse();
  return rows
    .map((r) => ({
      at: String(r[0] ?? ""),
      user: String(r[1] ?? ""),
      action: String(r[2] ?? ""),
      target: String(r[3] ?? ""),
      detail: String(r[4] ?? ""),
    }));
}
