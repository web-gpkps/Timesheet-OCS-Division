import "server-only";

import { readEntries, toViews } from "@/data/entries";
import { readMaster, type MasterData } from "@/data/master";
import { visiblePeople } from "@/domain/access";
import { ENTRY_STATUSES, type EntryView, type SessionUser } from "@/domain/types";
import { jakartaNow, monthOf } from "@/lib/time";

export interface HistoryQuery {
  bulan?: string;
  nama?: string;
  status?: string;
}

export interface HistoryData {
  month: string;
  person: string;
  status: string;
  master: MasterData;
  people: MasterData["people"];
  rows: EntryView[];
  today: string;
}

/**
 * Daftar Riwayat sesuai filter (bulan, nama, status) dan hak lihat pengguna, dari data yang sudah dibaca.
 * Dipakai bersama oleh halaman Riwayat dan unduhan Excel agar isinya selalu sama.
 */
export function filterHistory(
  user: SessionUser,
  query: HistoryQuery,
  master: MasterData,
  entries: Awaited<ReturnType<typeof readEntries>>,
): HistoryData {
  const now = jakartaNow();
  const month = /^\d{4}-\d{2}$/.test(query.bulan ?? "") ? query.bulan! : monthOf(now.date);
  const people = visiblePeople(user, master.people);
  const names = new Set(people.map((p) => p.name));
  const person = query.nama && names.has(query.nama) ? query.nama : "";
  const status = (ENTRY_STATUSES as readonly string[]).includes(query.status ?? "") ? query.status! : "";

  const rows = toViews(entries, master.people, master.activities)
    .filter((e) => names.has(e.name) && monthOf(e.date) === month)
    .filter((e) => !person || e.name === person)
    .filter((e) => !status || e.status === status)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.startSecs ?? 0) - (a.startSecs ?? 0));

  return { month, person, status, master, people, rows, today: now.date };
}

/** Membaca master dan entri lalu menyaring (dipakai unduhan Excel). */
export async function loadHistory(user: SessionUser, query: HistoryQuery): Promise<HistoryData> {
  const [master, entries] = await Promise.all([readMaster(), readEntries()]);
  return filterHistory(user, query, master, entries);
}
