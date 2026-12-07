import "server-only";

import { cache } from "react";
import { routinePeriod, routinesFor, type RoutineKind } from "@/domain/jadwal";
import type { SessionUser } from "@/domain/types";
import { todayJakarta } from "@/lib/time";
import { getTransport } from "@/sheets";
import { TAB } from "@/sheets/config";
import type { CellValue, ReadOptions } from "@/sheets/transport";
import { logAction, stamp } from "./log";
import { readMaster } from "./master";

const RANGE = `'${TAB.rutinSelesai}'!A2:G`;
const text = (v: CellValue | undefined): string => (v === undefined ? "" : String(v).trim());

export interface RutinDone {
  id: string;
  code: string;
  name: string;
  frequency: RoutineKind;
  /** Tanggal untuk Harian, Senin pekan itu untuk Mingguan. */
  period: string;
  doneAt: string;
  note: string;
}

interface Positioned {
  item: RutinDone;
  row: number;
}

async function load(options?: ReadOptions): Promise<Positioned[]> {
  let rows: CellValue[][];
  try {
    rows = await getTransport().readRange(RANGE, options);
  } catch (error) {
    // Tab belum dibuat: halaman tetap jalan, semua rutin tampil belum dicentang.
    if (/Unable to parse range|not found/i.test(error instanceof Error ? error.message : "")) return [];
    throw error;
  }
  const out: Positioned[] = [];
  rows.forEach((c, index) => {
    const id = text(c[0]);
    const frequency = text(c[3]) as RoutineKind;
    if (!id || (frequency !== "Harian" && frequency !== "Mingguan")) return;
    out.push({
      row: index + 2,
      item: { id, code: text(c[1]), name: text(c[2]), frequency, period: text(c[4]), doneAt: text(c[5]), note: text(c[6]) },
    });
  });
  return out;
}

/** Hanya baris yang masih berstatus selesai (Selesai pada terisi). */
export const readRutinDone = cache(async (): Promise<RutinDone[]> =>
  (await load({ cacheMs: 10_000 })).map((p) => p.item).filter((r) => r.doneAt),
);

export type RutinResult = { ok: true } | { ok: false; error: string };

/**
 * Mencentang atau membatalkan centang rutin untuk PENGGUNA SENDIRI pada periode berjalan
 * (hari ini untuk Harian, pekan ini untuk Mingguan). Aman diulang; dicatat ke Log Aktivitas.
 */
export async function setRutinDone(user: SessionUser, code: string, done: boolean): Promise<RutinResult> {
  const master = await readMaster();
  const me = master.people.find((p) => p.name === user.name);
  const routine = routinesFor({ name: user.name, jabatan: me?.jabatan ?? user.jabatan }, master.activities).find((r) => r.code === code);
  if (!routine) return { ok: false, error: "Kegiatan rutin ini bukan milik Anda." };

  const period = routinePeriod(routine.frequency, todayJakarta());
  const id = `${code}|${user.name}|${period}`;
  const existing = (await load()).find((p) => p.item.id === id);
  const label = `${routine.frequency} ${period} | ${routine.name}`;

  if (existing) {
    if (!!existing.item.doneAt === done) return { ok: true };
    await getTransport().writeRanges([
      { range: `'${TAB.rutinSelesai}'!F${existing.row}`, values: [[done ? stamp() : ""]] },
    ]);
  } else if (done) {
    await getTransport().appendRows(TAB.rutinSelesai, [[id, code, user.name, routine.frequency, period, stamp(), ""]]);
  } else {
    return { ok: true };
  }
  await logAction(user.name, done ? "Rutin selesai" : "Rutin dibatalkan", id, label);
  return { ok: true };
}
