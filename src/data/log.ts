import "server-only";

import type { LogLine } from "@/domain/types";
import { jakartaNow } from "@/lib/time";
import { getTransport } from "@/sheets";
import { TAB } from "@/sheets/config";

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
 */
export async function logAction(
  user: string,
  action: string,
  target: string,
  detail: string,
): Promise<void> {
  try {
    await getTransport().appendRows(TAB.log, [[stamp(), user, action, target, detail.slice(0, 900)]]);
  } catch (error) {
    console.error("Gagal menulis Log Aktivitas", error);
  }
}

/** Same short page cache as the other tabs; every write through the app drops it. */
const LOG_READ_CACHE_MS = 10_000;

export async function readLog(limit = 150): Promise<LogLine[]> {
  const rows = await getTransport().readRange(`'${TAB.log}'!A2:E`, { cacheMs: LOG_READ_CACHE_MS });
  return rows
    .slice(-limit)
    .reverse()
    .map((r) => ({
      at: String(r[0] ?? ""),
      user: String(r[1] ?? ""),
      action: String(r[2] ?? ""),
      target: String(r[3] ?? ""),
      detail: String(r[4] ?? ""),
    }));
}
