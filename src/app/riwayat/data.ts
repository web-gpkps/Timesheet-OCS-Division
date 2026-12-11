import "server-only";

import { readEntries, readEntriesAll, toViews } from "@/data/entries";
import { readMaster, type MasterData } from "@/data/master";
import { canSeeTestData, visiblePeople } from "@/domain/access";
import { sessionChains } from "@/domain/continuation";
import { TEST_ACCOUNT_NAME, testPerson } from "@/domain/test-account";
import { ENTRY_STATUSES, type EntryView, type SessionUser } from "@/domain/types";
import { parseReportQuery } from "@/app/rekap/model";
import { jakartaNow, monthName, monthOf } from "@/lib/time";

export interface HistoryQuery {
  bulan?: string;
  nama?: string;
  status?: string;
  /** Rentang (semua, harian, mingguan, bulanan, tahunan). Tanpa ini yang dipakai filter Bulan. */
  periode?: string;
  tanggal?: string;
  tahun?: string;
}

export interface HistoryData {
  month: string;
  /** Rentang yang dipakai, dalam kata (untuk judul berkas). */
  periodLabel: string;
  /** Bagian nama berkas, mis. `2026-12` atau `2026-12-07-sd-2026-12-13`. */
  fileKey: string;
  person: string;
  status: string;
  master: MasterData;
  people: MasterData["people"];
  /** Semua sesi dalam rentang (untuk jam dan ekspor). Tampilan memakai `rows` tanpa yang digantikan, digabung dengan `before`. */
  rows: EntryView[];
  /** Id sesi terakhir -> sesi-sesi sebelumnya dari pekerjaan yang sama (boleh lain hari), terlama dulu. */
  before: Map<string, EntryView[]>;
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
  // Akun uji bukan pegawai. Admin Analyst dan akun uji melihatnya sebagai pilihan nama tersendiri; baris ujinya baru tampil bila
  // nama itu dipilih (akun uji sendiri selalu melihat miliknya), sehingga daftar bawaan tetap bersih.
  const test = canSeeTestData(user) && master.testAccount ? testPerson(master.testAccount) : null;
  const people = visiblePeople(user, master.people);
  const names = new Set(people.map((p) => p.name));
  if (test && (user.test || query.nama === TEST_ACCOUNT_NAME)) names.add(test.name);
  const person = query.nama && names.has(query.nama) ? query.nama : "";
  const status = (ENTRY_STATUSES as readonly string[]).includes(query.status ?? "") ? query.status! : "";

  // Unduhan memilih rentang lewat `periode`; halaman Riwayat tetap memakai satu bulan dari filter Bulan.
  let month = /^\d{4}-\d{2}$/.test(query.bulan ?? "") ? query.bulan! : monthOf(now.date);
  let from = `${month}-01`;
  let to = `${month}-31`;
  let periodLabel = `${monthName(Number(month.slice(5, 7)) - 1)} ${month.slice(0, 4)}`;
  let fileKey = month;
  if (query.periode === "semua") {
    // Tanpa batas tanggal: seluruh riwayat.
    from = "0000-01-01";
    to = "9999-12-31";
    periodLabel = "Semua riwayat";
    fileKey = "semua";
  } else if (query.periode) {
    const info = parseReportQuery(query);
    ({ month, from, to } = { month: info.month, from: info.from, to: info.to });
    periodLabel = info.label;
    fileKey = info.periode === "mingguan" ? `${from}-sd-${to}` : info.periode === "harian" ? from : info.periode === "tahunan" ? String(info.year) : info.month;
  }

  const all = toViews(entries, test ? [...master.people, test] : master.people, master.activities);
  const { before } = sessionChains(all);
  const rows = all
    .filter((e) => names.has(e.name) && e.date >= from && e.date <= to)
    .filter((e) => !person || e.name === person)
    .filter((e) => !status || e.status === status)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.startSecs ?? 0) - (a.startSecs ?? 0));

  return { month, periodLabel, fileKey, person, status, master, people: test ? [...people, test] : people, rows, before, today: now.date };
}

/** Membaca master dan entri lalu menyaring (dipakai unduhan Excel). */
export async function loadHistory(user: SessionUser, query: HistoryQuery): Promise<HistoryData> {
  const [master, entries] = await Promise.all([readMaster(), canSeeTestData(user) ? readEntriesAll() : readEntries()]);
  return filterHistory(user, query, master, entries);
}
