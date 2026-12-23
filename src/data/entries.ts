import "server-only";

import { randomBytes } from "node:crypto";
import { cache } from "react";
import { canEditEntryOf, isAdmin } from "@/domain/access";
import { workHours } from "@/domain/break-time";
import { checkEntryTiming } from "@/domain/entry-rules";
import { chainIds, continuations } from "@/domain/continuation";
import { creditOverlap } from "@/domain/overlap";
import { leaveWorkdays } from "@/domain/leave";
import { isTestName } from "@/domain/test-account";
import { checkEvidenceLink, linkCellError, splitLinks, viewOnlyLink } from "@/domain/evidence-file";
import type {
  Activity,
  Entry,
  EntryKind,
  EntrySource,
  EntryStatus,
  EntryView,
  Person,
  SessionUser,
} from "@/domain/types";
import { ENTRY_STATUSES } from "@/domain/types";
import {
  MAX_PROGRESS_UPDATES,
  parseProgress,
  serializeProgress,
  uniqueStamp,
  type ProgressInput,
  type ProgressUpdate,
} from "@/domain/progress";
import {
  intervalsOverlap,
  type EntryInput,
  type FinishInput,
  type StartInput,
} from "@/domain/validate";
import {
  dateToSerial,
  durationHours,
  fractionToSecs,
  jakartaNow,
  parseClock,
  secsToFraction,
  serialToDate,
} from "@/lib/time";
import { getTransport } from "@/sheets";
import { INPUT_FIRST_ROW, INPUT_LAST_ROW, TAB } from "@/sheets/config";
import { PAGE_READ, type CellValue, type RangeUpdate, type ReadOptions } from "@/sheets/transport";
import { logAction, stamp } from "./log";
import { readMaster } from "./master";
import { adoptRunningTodo, loadTodosEarly, markTodoRunning, markTodoDone, markTodoOpen, repointRunningTodo, syncTodoText } from "./todos";

export type Result<T = void> =
  | { ok: true; value: T }
  | { ok: false; errors: Record<string, string> };

const fail = (message: string, field = "form"): { ok: false; errors: Record<string, string> } => ({
  ok: false,
  errors: { [field]: message },
});

const DATA_RANGE = `'${TAB.input}'!A${INPUT_FIRST_ROW}:V${INPUT_LAST_ROW}`;

const text = (v: CellValue | undefined): string => (v === undefined ? "" : String(v).trim());

function parseDate(v: CellValue | undefined): string {
  if (typeof v === "number") return serialToDate(v);
  const s = text(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  return "";
}

function parseTime(v: CellValue | undefined): number | null {
  if (typeof v === "number") return fractionToSecs(v);
  const s = text(v);
  return s ? parseClock(s) : null;
}

function fnv(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** Rows typed straight into the sheet have no ID yet; derive a stable one from their content. */
function legacyId(row: number, cells: CellValue[]): string {
  return `x${row}-${fnv([0, 1, 2, 4].map((i) => text(cells[i])).join("|"))}`;
}

function toEntry(cells: CellValue[], row: number): Entry | null {
  const date = parseDate(cells[0]);
  const name = text(cells[1]);
  const activity = text(cells[2]);
  const description = text(cells[3]);
  const id = text(cells[15]);
  if (!date && !name && !activity && !description && !id) return null;

  const startSecs = parseTime(cells[4]);
  const endSecs = parseTime(cells[5]);
  const rawStatus = text(cells[7]);
  const status: EntryStatus = (ENTRY_STATUSES as readonly string[]).includes(rawStatus)
    ? (rawStatus as EntryStatus)
    : endSecs === null
      ? "Proses"
      : "Selesai";
  const startedAt = Date.parse(text(cells[16]));
  const endedAt = Date.parse(text(cells[17]));
  const [rawSource = "", parent = ""] = text(cells[20]).split(">");
  const source = rawSource.trim();

  return {
    id: id || legacyId(row, cells),
    row,
    date,
    name,
    activity,
    description,
    startSecs,
    endSecs,
    // Lama kotor (selesai dikurangi mulai), sama dengan rumus Sheet. Jam istirahat dipotong di `toViews`, tempat jenis kegiatannya diketahui.
    hours: startSecs !== null && endSecs !== null ? durationHours(startSecs, endSecs) : null,
    status,
    links: splitLinks(text(cells[8])),
    note: text(cells[9]),
    startedAt: Number.isFinite(startedAt) ? startedAt : null,
    endedAt: Number.isFinite(endedAt) ? endedAt : null,
    updatedAt: text(cells[18]),
    correctionReason: text(cells[19]),
    source: (["timer", "manual", "koreksi"].includes(source) ? source : "sheet") as EntrySource,
    continuedFrom: parent.trim(),
    progress: parseProgress(text(cells[21])),
  };
}

async function readAll(options: ReadOptions): Promise<Entry[]> {
  const rows = await getTransport().readRange(DATA_RANGE, options);
  const out: Entry[] = [];
  rows.forEach((cells, index) => {
    const entry = toEntry(cells, INPUT_FIRST_ROW + index);
    if (entry) out.push(entry);
  });
  return out;
}

/** Untuk tampilan halaman: cache pendek dan data basi dilayani seketika (lihat `PAGE_READ`). Keputusan menulis selalu baca segar lewat `loadRows`. */
export const readEntriesAll = cache(() => readAll(PAGE_READ));

/**
 * Bacaan bawaan untuk semua halaman dan laporan: TANPA pekerjaan akun uji (lihat `domain/test-account`), sehingga tidak
 * mungkin ikut hitungan, rekap, ekspor, atau terlihat orang lain. Halaman yang memang boleh menampilkan data uji
 * (akun uji sendiri, Admin Analyst di Riwayat) memakai `readEntriesAll` dan menyaringnya sendiri.
 */
export const readEntries = cache(async () => (await readEntriesAll()).filter((e) => !isTestName(e.name)));

/** Menghapus semua pekerjaan akun uji (sel dikosongkan, baris tetap). Dikembalikan: jumlah baris yang dihapus. */
export function purgeTestEntries(actor: string): Promise<number> {
  return serialized(async () => {
    const { entries } = await loadRows();
    const mine = entries.filter((e) => isTestName(e.name));
    if (mine.length === 0) return 0;
    const range = (a: string, b: string, row: number) => `'${TAB.input}'!${a}${row}:${b}${row}`;
    await getTransport().clearRanges(mine.flatMap((e) => [range("A", "F", e.row), range("H", "J", e.row), range("P", "V", e.row)]));
    await logAction(actor, "Hapus data uji", "Admin Testing", `${mine.length} pekerjaan`);
    return mine.length;
  });
}

export function kindOf(group: string): EntryKind {
  if (group.startsWith("9")) return "Di luar rencana";
  if (group.startsWith("0")) return "Tidak bekerja";
  return "Rencana kerja";
}

/** Joins an entry with what the sheet's formulas derive (jabatan, kode, kelompok, jenis). */
export function toViews(
  entries: readonly Entry[],
  people: readonly Person[],
  activities: readonly Activity[],
): EntryView[] {
  const byName = new Map(people.map((p) => [p.name, p]));
  const byActivity = new Map(activities.map((a) => [a.name, a]));
  // Hari tidak masuk (sakit/cuti/izin) berdiri sendiri: tidak ikut membagi jam dengan pekerjaan lain pada jam yang sama.
  const credit = creditOverlap(entries.filter((e) => kindOf(byActivity.get(e.activity)?.group ?? "") !== "Tidak bekerja"));
  const replaced = continuations(entries);
  return entries.map((e) => {
    const activity = byActivity.get(e.activity);
    const group = activity?.group ?? "";
    // Jam istirahat tidak terhitung di semua pekerjaan, termasuk data lama; hari tidak masuk tetap satu hari kerja penuh.
    const net = kindOf(group) === "Tidak bekerja" || e.startSecs === null || e.endSecs === null ? e.hours : workHours(e.date, e.startSecs, e.endSecs);
    return {
      ...e,
      hours: credit.get(e.id) ?? net,
      realHours: net,
      jabatan: byName.get(e.name)?.jabatan ?? "",
      code: activity?.code ?? "",
      group,
      kind: kindOf(group),
      running: e.startSecs !== null && e.endSecs === null && e.status === "Proses",
      superseded: replaced.has(e.id),
    };
  });
}

// ── Writes ────────────────────────────────────────────────────────────────────

/**
 * Every write re-reads the sheet and finds its target by ID, never by remembered row
 * number, so a save lands on the right row even if someone sorted or edited the sheet in
 * between. Serialising the read-modify-write pairs narrows the race between two requests
 * on one server instance; across instances it is not a lock.
 */
let chain: Promise<unknown> = Promise.resolve();
function serialized<T>(work: () => Promise<T>): Promise<T> {
  const next = chain.then(work, work);
  chain = next.catch(() => undefined);
  return next;
}

/**
 * Rencana diselesaikan di dalam kunci serial dan galatnya tetap dilempar ke pemanggil. Log berangkat bersamaan
 * dan dititipkan ke after() oleh `logAction`, jadi tidak ditunggu dan galatnya hanya dilaporkan.
 */
async function alongsideLog(parts: [plan: Promise<unknown> | undefined, log: Promise<void>]): Promise<void> {
  const [plan] = await Promise.allSettled(parts);
  if (plan.status === "rejected") throw plan.reason;
}

const newId = (): string => `e${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
const isoUtc = (epoch: number | null): string => (epoch === null ? "" : new Date(epoch).toISOString());

/** Writes only the cells the app owns — never the formula columns G and K–O. */
function entryUpdates(e: Entry, row: number): RangeUpdate[] {
  const range = (a: string, b: string) => `'${TAB.input}'!${a}${row}:${b}${row}`;
  return [
    {
      range: range("A", "F"),
      values: [[
        dateToSerial(e.date),
        e.name,
        e.activity,
        e.description,
        e.startSecs === null ? "" : secsToFraction(e.startSecs),
        e.endSecs === null ? "" : secsToFraction(e.endSecs),
      ]],
    },
    { range: range("H", "J"), values: [[e.status, e.links.join("\n"), e.note]] },
    {
      range: range("P", "U"),
      values: [[
        e.id,
        isoUtc(e.startedAt),
        isoUtc(e.endedAt),
        e.updatedAt,
        e.correctionReason,
        // Tautan lanjutan dititipkan di sel sumber: "timer>idSebelumnya".
        (e.source === "sheet" ? "manual" : e.source) + (e.continuedFrom ? `>${e.continuedFrom}` : ""),
      ]],
    },
  ];
}

function firstFreeRow(rows: CellValue[][], skip?: ReadonlySet<number>): number | null {
  for (let i = 0; i < INPUT_LAST_ROW - INPUT_FIRST_ROW + 1; i++) {
    if (skip?.has(INPUT_FIRST_ROW + i)) continue;
    const cells = rows[i];
    const empty = !cells || [0, 1, 2, 3, 4, 5, 15].every((c) => text(cells[c]) === "");
    if (empty) return INPUT_FIRST_ROW + i;
  }
  return null;
}

async function loadRows(): Promise<{ rows: CellValue[][]; entries: Entry[] }> {
  const rows = await getTransport().readRange(DATA_RANGE);
  const entries: Entry[] = [];
  rows.forEach((cells, index) => {
    const e = toEntry(cells, INPUT_FIRST_ROW + index);
    if (e) entries.push(e);
  });
  return { rows, entries };
}

function findById(entries: Entry[], id: string): Entry | undefined {
  return entries.find((e) => e.id === id);
}

const clockLabel = (secs: number): string =>
  `${String(Math.floor(secs / 3600)).padStart(2, "0")}:${String(Math.floor((secs % 3600) / 60)).padStart(2, "0")}`;

/** Klik Mulai: the server stamps the clock, so the start time cannot be typed in. */
export function startEntry(user: SessionUser, input: StartInput): Promise<Result<string>> {
  return serialized(async () => {
    const todos = input.todoId || input.asPlan ? loadTodosEarly() : undefined; // sama tick dengan baca entri: satu batchGet
    const { rows, entries } = await loadRows();
    // Pekerjaan yang sama (kegiatan dan uraian sama) tidak boleh berjalan dua kali: mencegah data ganda dan status yang tidak sinkron
    // (satu selesai, salinannya masih berjalan) saat Mulai atau Lanjutkan task ditekan berulang.
    const twin = entries.find(
      (e) => e.name === user.name && e.startSecs !== null && e.endSecs === null && e.activity === input.activity && e.description === input.description,
    );
    if (twin) return fail("Pekerjaan ini sudah berjalan. Pilih di panel Sedang dikerjakan, atau akhiri dulu sebelum memulainya lagi.");

    const row = firstFreeRow(rows);
    if (row === null) return fail("Input Harian di Database penuh (3.000 baris). Hubungi admin.");

    // Mulai dari rencana lanjutan (bukan tombol Teruskan): pekerjaan Tertunda milik sendiri dengan kegiatan dan uraian yang sama persis
    // dan belum punya lanjutan dianggap sesi sebelumnya, supaya yang Tertunda tidak terus terhitung Tertunda setelah dikerjakan lagi.
    let parent = input.continuedFrom ?? "";
    if (!parent) {
      const taken = new Set(entries.map((e) => e.continuedFrom).filter(Boolean));
      parent =
        entries
          .filter(
            (e) =>
              e.name === user.name && e.status === "Tertunda" && e.endSecs !== null && e.activity === input.activity &&
              e.description === input.description && !taken.has(e.id),
          )
          .sort((a, b) => b.date.localeCompare(a.date) || (b.startSecs ?? 0) - (a.startSecs ?? 0))[0]?.id ?? "";
    }

    const now = jakartaNow();

    const entry: Entry = {
      id: newId(),
      row,
      date: now.date,
      name: user.name,
      activity: input.activity,
      description: input.description,
      startSecs: now.secs,
      endSecs: null,
      hours: null,
      status: "Proses",
      links: [],
      note: "",
      startedAt: now.epoch,
      endedAt: null,
      updatedAt: stamp(now.epoch),
      correctionReason: "",
      source: "timer",
      continuedFrom: parent,
      progress: [],
    };
    await getTransport().writeRanges(entryUpdates(entry, row));
    // Plan update and log do not depend on each other: one round trip instead of two.
    await alongsideLog([
      input.todoId
        ? markTodoRunning(input.todoId, user.name, entry.id, todos)
        : input.asPlan
          ? adoptRunningTodo(user.name, now.date, input.activity, input.description, entry.id, todos)
          : undefined,
      logAction(user.name, "Mulai", entry.id, `${input.activity} — ${input.description}`),
    ]);
    return { ok: true, value: entry.id };
  });
}

/** Klik Selesai: end time and duration come from the server clock. */
/** Nilai hasil: true bila pekerjaan Tertunda dan belum punya rencana (To Do) yang menaunginya, jadi perlu dilanjutkan besok. */
export function finishEntry(user: SessionUser, id: string, input: FinishInput): Promise<Result<boolean>> {
  return serialized(async () => {
    const todos = loadTodosEarly(); // sama tick dengan baca entri: satu batchGet
    const { entries } = await loadRows();
    const entry = findById(entries, id);
    if (!entry) return fail("Pekerjaan tidak ditemukan.");
    if (entry.name !== user.name) return fail("Anda hanya bisa menyelesaikan pekerjaan Anda sendiri.");
    if (entry.endSecs !== null || entry.startSecs === null) return fail("Pekerjaan ini sudah selesai.");

    const now = jakartaNow();
    // Started yesterday and forgotten: the clock has wrapped past midnight, so the
    // measured time would be wrong. Make the person state the real end time instead.
    if (entry.date !== now.date) {
      return fail(
        "Pekerjaan ini dimulai di hari sebelumnya. Gunakan Koreksi untuk mengisi jam selesai yang sebenarnya.",
      );
    }
    const updated: Entry = {
      ...entry,
      description: input.description ?? entry.description,
      endSecs: now.secs,
      hours: workHours(entry.date, entry.startSecs, now.secs),
      status: input.status,
      note: input.note,
      endedAt: now.epoch,
      updatedAt: stamp(now.epoch),
    };
    await getTransport().writeRanges(entryUpdates({ ...updated, id: entry.id }, entry.row));
    let carry = false;
    // Dialog Akhiri boleh mengubah uraian: rencana terkait ikut berubah sebelum ditandai Selesai/Belum.
    const sync = updated.description !== entry.description
      ? syncTodoText(entry.id, updated.activity, updated.description, todos)
      : Promise.resolve();
    await alongsideLog([
      sync.then(() =>
        input.status === "Selesai"
          ? markTodoDone(entry.id, todos)
          : markTodoOpen(entry.id, todos).then((found) => { carry = !found; }),
      ),
      logAction(user.name, "Selesai", entry.id, `${updated.hours} jam, ${input.status}`),
    ]);
    return { ok: true, value: carry };
  });
}

/**
 * Pekerjaan yang masih berjalan melewati jam 12 malam tidak dihentikan sendiri. Saat pegawainya menjawab "masih dikerjakan",
 * sesi lama ditutup pukul 23:59:59 tanggal mulainya (status Selesai, digantikan) dan sesi lanjutan dibuka hari ini pukul 00:00:00
 * (tertaut lewat `continuedFrom`), sehingga jam tiap hari tercatat di harinya dan waktu berjalan tetap tersambung. Bila ternyata lupa
 * diakhiri, pegawai memakai Koreksi untuk mengisi jam selesai yang sebenarnya (alur lama, tidak diubah).
 */
export function continueAcrossMidnight(user: SessionUser, id: string): Promise<Result<string>> {
  return serialized(async () => {
    const { rows, entries } = await loadRows();
    const entry = findById(entries, id);
    if (!entry) return fail("Pekerjaan tidak ditemukan.");
    if (entry.name !== user.name) return fail("Hanya pemilik pekerjaan yang bisa melanjutkannya.");
    if (entry.endSecs !== null || entry.startSecs === null) return fail("Pekerjaan ini sudah selesai.");
    const now = jakartaNow();
    if (entry.date >= now.date) return fail("Pekerjaan ini dimulai hari ini; tidak perlu disambung.");

    const row = firstFreeRow(rows);
    if (row === null) return fail("Input Harian di Database penuh (3.000 baris). Hubungi admin.");

    const endOfDay = 86_399;
    const closedAt = Date.parse(`${entry.date}T23:59:59+07:00`);
    const closed: Entry = {
      ...entry,
      endSecs: endOfDay,
      hours: workHours(entry.date, entry.startSecs, endOfDay),
      status: "Selesai",
      endedAt: closedAt,
      updatedAt: stamp(now.epoch),
    };
    const next: Entry = {
      id: newId(),
      row,
      date: now.date,
      name: user.name,
      activity: entry.activity,
      description: entry.description,
      startSecs: 0,
      endSecs: null,
      hours: null,
      status: "Proses",
      links: [],
      note: "",
      startedAt: Date.parse(`${now.date}T00:00:00+07:00`),
      endedAt: null,
      updatedAt: stamp(now.epoch),
      correctionReason: "",
      source: "timer",
      continuedFrom: entry.id,
      progress: [],
    };
    await getTransport().writeRanges([...entryUpdates({ ...closed, id: entry.id }, entry.row), ...entryUpdates(next, row)]);
    await alongsideLog([
      repointRunningTodo(entry.id, next.id),
      logAction(user.name, "Lanjut lewat tengah malam", next.id, `${entry.activity} — ${entry.description} (dari ${entry.date})`),
    ]);
    return { ok: true, value: next.id };
  });
}

/**
 * Entry made after the fact (forgot to press Mulai) or a correction of an existing one.
 * Always carries a reason; the reason, source and time of change stay on the row.
 */
export function createManualEntry(user: SessionUser, input: EntryInput): Promise<Result<string>> {
  return serialized(async () => {
    const owner = isAdmin(user.role) && input.name ? input.name : user.name;
    const { rows } = await loadRows();
    const master = await readMaster();
    if (!master.people.some((p) => p.name === owner)) return fail("Pegawai tidak dikenal.", "name");

    const now = jakartaNow();
    const late = checkEntryTiming(input, now);
    if (late) return fail(late.message, late.field);
    const row = firstFreeRow(rows);
    if (row === null) return fail("Input Harian di Database penuh (3.000 baris). Hubungi admin.");

    const entry: Entry = {
      id: newId(),
      row,
      date: input.date,
      name: owner,
      activity: input.activity,
      description: input.description,
      startSecs: input.start,
      endSecs: input.end,
      hours: input.end === null ? null : durationHours(input.start, input.end),
      status: input.status,
      links: [],
      note: input.note,
      startedAt: null,
      endedAt: null,
      updatedAt: stamp(),
      correctionReason: input.reason,
      source: "manual",
      continuedFrom: "",
      progress: [],
    };
    await getTransport().writeRanges(entryUpdates(entry, row));
    await logAction(user.name, "Isi manual", entry.id, `${owner} ${input.date} ${input.activity}: ${input.reason || "(tanpa alasan)"}`);
    return { ok: true, value: entry.id };
  });
}

export interface LeaveEntriesInput {
  from: string;
  to: string;
  reason: string;
  note: string;
  /** Kegiatan berkelompok "0. Tidak bekerja". */
  activity: string;
  holidays: ReadonlySet<string>;
  /** Hanya dipakai Admin Analyst; yang lain selalu menandai dirinya sendiri. */
  name?: string;
}

/**
 * Menandai hari tidak masuk (sakit/cuti/izin): satu pekerjaan "Tidak bekerja" sehari penuh (08:00 + jam kerja per hari) untuk tiap hari
 * kerja dalam rentang yang belum ditandai. Hari itu tidak dihitung sebagai hari kosong: acuan jamnya berkurang sebesar jam ini
 * (lihat `domain/report` dan Ringkasan). Tidak memakai pemeriksaan "jam belum terjadi" karena sehari penuh memang melewati jam sekarang.
 * Dikembalikan: jumlah hari yang ditandai (0 bila semuanya sudah ditandai atau libur).
 */
export function createLeaveEntries(user: SessionUser, input: LeaveEntriesInput): Promise<Result<number>> {
  return serialized(async () => {
    const owner = isAdmin(user.role) && input.name ? input.name : user.name;
    const { rows, entries } = await loadRows();
    const master = await readMaster();
    const person = master.people.find((p) => p.name === owner) ?? (isTestName(owner) ? master.testAccount : null);
    if (!person) return fail("Pegawai tidak dikenal.", "name");
    const activity = master.activities.find((a) => a.name === input.activity);
    if (!activity || kindOf(activity.group) !== "Tidak bekerja") return fail("Kegiatan tidak dikenal.", "activity");

    const groupOf = new Map(master.activities.map((a) => [a.name, a.group]));
    const already = new Set(
      entries.filter((e) => e.name === owner && kindOf(groupOf.get(e.activity) ?? "") === "Tidak bekerja").map((e) => e.date),
    );
    const dates = leaveWorkdays(input.from, input.to, input.holidays, already);
    if (dates.length === 0) return { ok: true, value: 0 };

    const start = 8 * 3600;
    const end = start + Math.round(person.hoursPerDay * 3600);
    const taken = new Set<number>();
    const writes: RangeUpdate[] = [];
    for (const date of dates) {
      const row = firstFreeRow(rows, taken);
      if (row === null) return fail("Input Harian di Database penuh (3.000 baris). Hubungi admin.");
      taken.add(row);
      const entry: Entry = {
        id: newId(),
        row,
        date,
        name: owner,
        activity: input.activity,
        description: input.reason,
        startSecs: start,
        endSecs: end,
        hours: durationHours(start, end),
        status: "Selesai",
        links: [],
        note: input.note,
        startedAt: null,
        endedAt: null,
        updatedAt: stamp(),
        correctionReason: `Tandai tidak masuk: ${input.reason}`,
        source: "manual",
        continuedFrom: "",
        progress: [],
      };
      writes.push(...entryUpdates(entry, row));
    }
    await getTransport().writeRanges(writes);
    await logAction(user.name, "Tidak masuk", owner, `${input.reason} ${dates[0]}${dates.length > 1 ? ` s.d. ${dates[dates.length - 1]}` : ""} (${dates.length} hari kerja)`);
    return { ok: true, value: dates.length };
  });
}

/** Nilai hasil seperti `finishEntry`: true bila Tertunda dan perlu dibuatkan rencana lanjutan. */
export function updateEntry(user: SessionUser, id: string, input: EntryInput): Promise<Result<boolean>> {
  return serialized(async () => {
    const { entries } = await loadRows();
    const entry = findById(entries, id);
    if (!entry) return fail("Pekerjaan tidak ditemukan.");
    if (!canEditEntryOf(user, entry.name)) return fail("Anda tidak boleh mengubah pekerjaan orang lain.");

    const now = jakartaNow();
    const late = checkEntryTiming(input, now);
    if (late) return fail(late.message, late.field);
    const before = `${entry.date} ${entry.startSecs === null ? "?" : clockLabel(entry.startSecs)}–${entry.endSecs === null ? "…" : clockLabel(entry.endSecs)} ${entry.status} “${entry.activity}” “${entry.description}”`;
    const updated: Entry = {
      ...entry,
      date: input.date,
      activity: input.activity,
      description: input.description,
      startSecs: input.start,
      endSecs: input.end,
      hours: input.end === null ? null : durationHours(input.start, input.end),
      status: input.status,
      note: input.note,
      updatedAt: stamp(),
      // Alasan boleh kosong untuk akun tertentu: alasan lama tetap tersimpan, tidak terhapus.
      correctionReason: input.reason || entry.correctionReason,
      source: "koreksi",
      // Closing a running task by hand clears the server stamp of the end it never had.
      endedAt: input.end === null ? null : entry.endedAt,
    };
    await getTransport().writeRanges(entryUpdates(updated, entry.row));
    // Koreksi yang mengganti kegiatan/uraian berlaku untuk semua sesi pekerjaan yang sama (lihat `retitleChain`).
    if (entry.activity !== updated.activity || entry.description !== updated.description) {
      await retitleChain(entries, entry, updated.activity, updated.description);
    }
    let carry = false;
    // Koreksi boleh mengubah kegiatan/uraian: rencana terkait ikut berubah.
    const sync = entry.activity !== updated.activity || entry.description !== updated.description
      ? syncTodoText(entry.id, updated.activity, updated.description)
      : Promise.resolve();
    await alongsideLog([
      sync.then(() =>
        updated.status === "Selesai"
          ? markTodoDone(entry.id)
          : updated.status === "Tertunda"
            ? markTodoOpen(entry.id).then((found) => { carry = !found; })
            : undefined,
      ),
      logAction(
        user.name, "Koreksi", entry.id,
        `${input.reason || "(tanpa alasan)"} | sebelum: ${before} | sesudah: ${input.date} ${clockLabel(input.start)}–${input.end === null ? "…" : clockLabel(input.end)} ${input.status}`,
      ),
    ]);
    return { ok: true, value: carry };
  });
}

/**
 * Satu pekerjaan yang dilanjutkan punya beberapa sesi (baris). Judul dan keterangan yang diubah lewat Edit atau Koreksi berlaku untuk
 * seluruh sesinya, supaya garis waktu, riwayat, dan laporan tidak menampilkan dua nama untuk pekerjaan yang sama. Jam, status, bukti,
 * dan progress sesi lain tidak disentuh. Dikembalikan: id sesi lain yang ikut berubah.
 */
async function retitleChain(entries: Entry[], entry: Entry, activity: string, description: string): Promise<string[]> {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const others = chainIds(entries, entry.id)
    .filter((id) => id !== entry.id)
    .map((id) => byId.get(id))
    .filter((e): e is Entry => e !== undefined && (e.activity !== activity || e.description !== description));
  if (others.length === 0) return [];
  await getTransport().writeRanges(
    others.flatMap((e) => [
      { range: `'${TAB.input}'!C${e.row}:D${e.row}`, values: [[activity, description]] },
      { range: `'${TAB.input}'!S${e.row}`, values: [[stamp()]] },
    ]),
  );
  await Promise.all(others.map((e) => syncTodoText(e.id, activity, description)));
  return others.map((e) => e.id);
}

/**
 * Edit ringan: hanya judul (kegiatan) dan keterangan (uraian) yang berubah. Jam, status, bukti, dan progress tidak disentuh, dan baris
 * tidak ditandai "Dikoreksi", jadi tidak perlu alasan. Perubahan tetap tercatat di Log (sebelum dan sesudah).
 */
export function editEntryText(user: SessionUser, id: string, input: { activity: string; description: string }): Promise<Result> {
  return serialized(async () => {
    const { entries } = await loadRows();
    const entry = findById(entries, id);
    if (!entry) return fail("Pekerjaan tidak ditemukan.");
    if (!canEditEntryOf(user, entry.name)) return fail("Anda tidak boleh mengubah pekerjaan orang lain.");
    if (entry.activity === input.activity && entry.description === input.description) {
      // Tidak ada perubahan pada pekerjaan; tetap samakan rencana terkait dan sesi lain pekerjaan ini bila sebelumnya tertinggal.
      await syncTodoText(entry.id, input.activity, input.description);
      await retitleChain(entries, entry, input.activity, input.description);
      return { ok: true, value: undefined };
    }
    const cell = (col: string) => `'${TAB.input}'!${col}${entry.row}`;
    await getTransport().writeRanges([
      { range: `${cell("C")}:D${entry.row}`, values: [[input.activity, input.description]] },
      { range: cell("S"), values: [[stamp()]] },
    ]);
    const alsoChanged = await retitleChain(entries, entry, input.activity, input.description);
    await alongsideLog([
      syncTodoText(entry.id, input.activity, input.description),
      logAction(
        user.name, "Edit", entry.id,
        `sebelum: “${entry.activity}” “${entry.description}” | sesudah: “${input.activity}” “${input.description}”` +
          (alsoChanged.length > 0 ? ` | ikut berubah di sesi lain: ${alsoChanged.length}` : ""),
      ),
    ]);
    return { ok: true, value: undefined };
  });
}

/** Removing an entry blanks its input cells; the sheet's formula columns and row stay put. */
export function deleteEntry(user: SessionUser, id: string, reason: string): Promise<Result> {
  return serialized(async () => {
    const { entries } = await loadRows();
    const entry = findById(entries, id);
    if (!entry) return fail("Pekerjaan tidak ditemukan.");
    if (!canEditEntryOf(user, entry.name)) return fail("Anda tidak boleh menghapus pekerjaan orang lain.");
    if (!reason.trim()) return fail("Alasan penghapusan wajib diisi.", "reason");

    const range = (a: string, b: string) => `'${TAB.input}'!${a}${entry.row}:${b}${entry.row}`;
    await getTransport().clearRanges([range("A", "F"), range("H", "J"), range("P", "V")]);
    await alongsideLog([
      markTodoOpen(entry.id),
      logAction(
        user.name, "Hapus", entry.id,
        `${reason.trim()} | ${entry.name} ${entry.date} ${entry.startSecs === null ? "?" : clockLabel(entry.startSecs)}–${entry.endSecs === null ? "…" : clockLabel(entry.endSecs)} “${entry.activity}” “${entry.description}” bukti: ${entry.links.join(" ")}`,
      ),
    ]);
    return { ok: true, value: undefined };
  });
}

/** Adds an evidence link to column I without touching any other cell. One URL per line. */
export function appendEvidenceLink(
  user: SessionUser,
  id: string,
  rawLink: string,
): Promise<Result<string>> {
  return serialized(async () => {
    const checked = checkEvidenceLink(rawLink);
    if (!checked.ok) return fail(checked.error, "link");
    const link = checked.value;
    const { entries } = await loadRows();
    const entry = findById(entries, id);
    if (!entry) return fail("Pekerjaan tidak ditemukan.");
    if (!canEditEntryOf(user, entry.name)) return fail("Anda tidak boleh menambah bukti pada pekerjaan orang lain.");

    const clean = viewOnlyLink(link);
    const full = linkCellError(entry.links, clean);
    if (full) return fail(full, "link");
    const merged = entry.links.includes(clean) ? entry.links : [...entry.links, clean];
    await getTransport().writeRanges([
      { range: `'${TAB.input}'!I${entry.row}:I${entry.row}`, values: [[merged.join("\n")]] },
      { range: `'${TAB.input}'!S${entry.row}:S${entry.row}`, values: [[stamp()]] },
    ]);
    await logAction(user.name, "Bukti", entry.id, clean);
    return { ok: true, value: clean };
  });
}

// ── Detail Progress (kolom V) ────────────────────────────────────────────────

const progressDetail = (u: ProgressUpdate): string => `${u.at} ${u.pct}% ${u.text}`;

/** Menulis kolom V (dan penanda "terakhir diubah") untuk satu baris; kolom lain tidak disentuh. */
async function writeProgress(row: number, list: readonly ProgressUpdate[]): Promise<void> {
  await getTransport().writeRanges([
    { range: `'${TAB.input}'!V${row}:V${row}`, values: [[serializeProgress(list)]] },
    { range: `'${TAB.input}'!S${row}:S${row}`, values: [[stamp()]] },
  ]);
}

/** Update progress baru. Waktunya dicatat server; hanya untuk pekerjaan yang masih berjalan. */
export function addProgress(user: SessionUser, id: string, input: ProgressInput): Promise<Result> {
  return serialized(async () => {
    const { entries } = await loadRows();
    const entry = findById(entries, id);
    if (!entry) return fail("Pekerjaan tidak ditemukan.");
    if (!canEditEntryOf(user, entry.name)) return fail("Anda tidak boleh menambah progress pada pekerjaan orang lain.");
    if (entry.startSecs === null || entry.endSecs !== null) {
      return fail("Progress hanya bisa ditambah selama pekerjaan masih berjalan.");
    }
    if (entry.progress.length >= MAX_PROGRESS_UPDATES) {
      return fail(`Sudah ada ${MAX_PROGRESS_UPDATES} update. Ubah atau hapus yang lama dulu.`, "text");
    }
    // Evidence opsional: hanya link yang sudah tersimpan di Bukti pekerjaan (hasil upload) yang boleh ditautkan.
    if (input.link && !entry.links.includes(input.link)) return fail("Evidence belum tersimpan di Bukti pekerjaan. Coba upload lagi.", "form");
    const now = jakartaNow();
    const update: ProgressUpdate = { at: uniqueStamp(now.epoch, entry.progress), pct: input.pct, text: input.text, links: input.link ? [input.link] : [] };
    await writeProgress(entry.row, [...entry.progress, update]);
    await logAction(user.name, "Progress", entry.id, progressDetail(update) + (input.link ? ` | evidence: ${input.link}` : ""));
    return { ok: true, value: undefined };
  });
}

/** Mengubah teks dan persen sebuah update. Waktu aslinya tetap, supaya urutan kerja tidak bergeser. */
export function editProgress(user: SessionUser, id: string, at: string, input: ProgressInput): Promise<Result> {
  return serialized(async () => {
    const { entries } = await loadRows();
    const entry = findById(entries, id);
    if (!entry) return fail("Pekerjaan tidak ditemukan.");
    if (!canEditEntryOf(user, entry.name)) return fail("Anda tidak boleh mengubah progress pekerjaan orang lain.");
    const before = entry.progress.find((u) => u.at === at);
    if (!before) return fail("Update progress tidak ditemukan. Mungkin sudah dihapus.");
    const after: ProgressUpdate = { at, pct: input.pct, text: input.text, links: before.links };
    await writeProgress(entry.row, entry.progress.map((u) => (u.at === at ? after : u)));
    await logAction(user.name, "Ubah progress", entry.id, `sebelum: ${progressDetail(before)} | sesudah: ${progressDetail(after)}`);
    return { ok: true, value: undefined };
  });
}

/**
 * Menautkan link evidence ke satu update progress. Link itu harus sudah ada di Bukti pekerjaan
 * (kolom I), yang terisi lewat upload Drive atau tambah link, jadi tidak ada link sembarang yang masuk.
 */
export function attachProgressEvidence(user: SessionUser, id: string, at: string, url: string): Promise<Result<string>> {
  return serialized(async () => {
    const { entries } = await loadRows();
    const entry = findById(entries, id);
    if (!entry) return fail("Pekerjaan tidak ditemukan.");
    if (!canEditEntryOf(user, entry.name)) return fail("Anda tidak boleh menambah evidence pada pekerjaan orang lain.");
    const target = entry.progress.find((u) => u.at === at);
    if (!target) return fail("Update progress tidak ditemukan. Mungkin sudah dihapus.");
    if (!entry.links.includes(url)) return fail("Link evidence belum tersimpan di Bukti pekerjaan.", "link");
    if (target.links.length === 1 && target.links[0] === url) return { ok: true, value: url };
    // Satu update hanya punya satu evidence: yang baru menggantikan yang lama. File lamanya tetap
    // ada di Bukti pekerjaan dan di Drive, hanya tidak lagi tertaut ke update ini.
    const after: ProgressUpdate = { ...target, links: [url] };
    await writeProgress(entry.row, entry.progress.map((u) => (u.at === at ? after : u)));
    await logAction(
      user.name, "Evidence progress", entry.id,
      `${at}: ${url}${target.links.length ? ` | menggantikan: ${target.links.join(" ")}` : ""}`,
    );
    return { ok: true, value: url };
  });
}

export function deleteProgress(user: SessionUser, id: string, at: string): Promise<Result> {
  return serialized(async () => {
    const { entries } = await loadRows();
    const entry = findById(entries, id);
    if (!entry) return fail("Pekerjaan tidak ditemukan.");
    if (!canEditEntryOf(user, entry.name)) return fail("Anda tidak boleh menghapus progress pekerjaan orang lain.");
    const before = entry.progress.find((u) => u.at === at);
    if (!before) return fail("Update progress tidak ditemukan. Mungkin sudah dihapus.");
    await writeProgress(entry.row, entry.progress.filter((u) => u.at !== at));
    await logAction(user.name, "Hapus progress", entry.id, progressDetail(before));
    return { ok: true, value: undefined };
  });
}

/** Pekerjaan berjalan milik `name` dengan uraian persis `description` (dipakai saat agenda dikembalikan). Baca segar. */
export async function findRunningEntry(name: string, description: string): Promise<Entry | undefined> {
  return (await loadRows()).entries.find(
    (e) => e.name === name && e.startSecs !== null && e.endSecs === null && e.status === "Proses" && e.description === description,
  );
}

/**
 * Lookup for the upload route's permission check; the caller checks permission. Uses the
 * short page cache (never stale data, so an entry made elsewhere is found): only the id, owner and file-name parts are read, and `appendEvidenceLink`
 * re-reads fresh before it writes, so a stale entry can never be written to.
 */
export async function findEntry(id: string): Promise<Entry | undefined> {
  return findById(await readAll({ cacheMs: PAGE_READ.cacheMs }), id);
}

/** Fresh read of every entry, for decisions that delete data (never the cached `readEntries`). */
export async function readEntriesFresh(): Promise<Entry[]> {
  return (await loadRows()).entries;
}
