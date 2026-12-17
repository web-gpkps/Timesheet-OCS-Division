import { ENTRY_STATUSES, type Activity, type EntryStatus } from "./types";
import { addDays, durationHours, formatClock, formatHours, isIsoDate, parseClock } from "@/lib/time";

export type FieldErrors = Record<string, string>;
export type Validated<T> = { ok: true; value: T } | { ok: false; errors: FieldErrors };

export const MAX_DESCRIPTION = 500;
export const MAX_NOTE = 500;
export const MAX_REASON = 300;
/** Longer than any plausible single task; catches a swapped AM/PM. */
export const MAX_TASK_HOURS = 14;
/** Earliest date an entry may carry; stops 1900-style typos from reaching the sheet. */
export const MIN_ENTRY_DATE = "2020-01-01";
/** How far ahead a plan may be dated. */
export const MAX_PLAN_DAYS_AHEAD = 60;

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Every write uses `valueInputOption: RAW`, so `=HYPERLINK(...)` typed into a field is
 * stored as inert text and never evaluated. Nothing to escape here; this stays as the
 * single place to add it if the write mode ever changes.
 */
export const neutralizeFormula = (text: string): string => text;

function checkActivity(name: string, activities: readonly Activity[], errors: FieldErrors) {
  if (!name) errors.activity = "Pilih kegiatan.";
  else if (!activities.some((a) => a.name === name)) {
    errors.activity = "Kegiatan tidak ada di daftar. Pilih dari daftar Kegiatan.";
  }
}

export interface StartInput {
  activity: string;
  description: string;
  todoId?: string;
  /** Mulai langsung dari form (bukan dari rencana/agenda/rutin): pekerjaannya ikut tercatat di Rencana Kerja Diluar Agenda. */
  asPlan?: boolean;
  /** Diisi server saat melanjutkan pekerjaan: id sesi sebelumnya. Tidak pernah dibaca dari isian pengguna. */
  continuedFrom?: string;
}

export function validateStart(raw: unknown, activities: readonly Activity[]): Validated<StartInput> {
  const errors: FieldErrors = {};
  if (!isRecord(raw)) return { ok: false, errors: { form: "Data tidak valid." } };
  const activity = str(raw.activity);
  const description = str(raw.description);
  checkActivity(activity, activities, errors);
  if (!description) errors.description = "Tulis uraian pekerjaan.";
  else if (description.length > MAX_DESCRIPTION) {
    errors.description = `Uraian maksimal ${MAX_DESCRIPTION} karakter.`;
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  const todoId = str(raw.todoId);
  return {
    ok: true,
    value: { activity, description: neutralizeFormula(description), todoId: todoId || undefined, asPlan: raw.asPlan === true && !todoId ? true : undefined },
  };
}

export interface FinishInput {
  status: EntryStatus;
  description?: string;
  note: string;
}

export function validateFinish(raw: unknown, noteOptional = false): Validated<FinishInput> {
  const errors: FieldErrors = {};
  if (!isRecord(raw)) return { ok: false, errors: { form: "Data tidak valid." } };
  const status = str(raw.status) as EntryStatus;
  if (status !== "Selesai" && status !== "Tertunda") {
    errors.status = "Pilih Selesai atau Tertunda.";
  }
  const description = str(raw.description);
  if (description.length > MAX_DESCRIPTION) {
    errors.description = `Uraian maksimal ${MAX_DESCRIPTION} karakter.`;
  }
  const note = str(raw.note);
  if (note.length > MAX_NOTE) errors.note = `Catatan maksimal ${MAX_NOTE} karakter.`;
  if (status === "Tertunda" && !note && !noteOptional) errors.note = "Tulis kendala yang membuat pekerjaan tertunda.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      status,
      description: description ? neutralizeFormula(description) : undefined,
      note: neutralizeFormula(note),
    },
  };
}

export interface EntryInput {
  date: string;
  /** Only honoured for managers; others always write as themselves. */
  name?: string;
  activity: string;
  description: string;
  start: number;
  /** Null keeps the entry running (edit of a running entry). */
  end: number | null;
  status: EntryStatus;
  note: string;
  reason: string;
}

export function validateEntry(
  raw: unknown,
  activities: readonly Activity[],
  today: string,
  /** Akun tertentu boleh mengosongkan alasan (lihat `canSkipReason`). Alasan yang diisi tetap divalidasi panjangnya. */
  reasonOptional = false,
): Validated<EntryInput> {
  const errors: FieldErrors = {};
  if (!isRecord(raw)) return { ok: false, errors: { form: "Data tidak valid." } };

  const date = str(raw.date);
  if (!isIsoDate(date)) errors.date = "Tanggal tidak valid.";
  else if (date > today) errors.date = "Tanggal tidak boleh di masa depan.";
  else if (date < MIN_ENTRY_DATE) errors.date = "Tanggal tidak boleh sebelum 1 Januari 2020.";

  const activity = str(raw.activity);
  checkActivity(activity, activities, errors);

  const description = str(raw.description);
  if (!description) errors.description = "Tulis uraian pekerjaan.";
  else if (description.length > MAX_DESCRIPTION) {
    errors.description = `Uraian maksimal ${MAX_DESCRIPTION} karakter.`;
  }

  const start = parseClock(str(raw.start));
  if (start === null) errors.start = "Jam mulai tidak valid (contoh 08:30).";
  const endText = str(raw.end);
  const end = endText === "" ? null : parseClock(endText);
  if (endText !== "" && end === null) errors.end = "Jam selesai tidak valid (contoh 10:15).";

  const status = str(raw.status) as EntryStatus;
  if (!ENTRY_STATUSES.includes(status)) errors.status = "Status tidak valid.";
  else if (end !== null && status === "Proses") {
    errors.status = "Pekerjaan yang sudah punya jam selesai harus Selesai atau Tertunda.";
  } else if (end === null && status !== "Proses") {
    errors.end = "Isi jam selesai, atau ubah status menjadi Proses.";
  }

  if (start !== null && end !== null) {
    if (start === end) errors.end = "Jam selesai sama dengan jam mulai.";
    else if (durationHours(start, end) > MAX_TASK_HOURS) {
      const hours = durationHours(start, end);
      errors.end =
        end < start
          ? `Jam selesai (${formatClock(end)}) lebih awal dari jam mulai (${formatClock(start)}), jadi dihitung melewati tengah malam (${formatHours(hours)}), lebih dari ${MAX_TASK_HOURS} jam. Periksa jam mulai dan selesai.`
          : `Durasi lebih dari ${MAX_TASK_HOURS} jam. Periksa jam mulai dan selesai.`;
    }
  }

  const note = str(raw.note);
  if (note.length > MAX_NOTE) errors.note = `Catatan maksimal ${MAX_NOTE} karakter.`;
  const reason = str(raw.reason);
  if (!reason && !reasonOptional) errors.reason = "Alasan wajib diisi agar perubahan bisa dipertanggungjawabkan.";
  else if (reason.length > MAX_REASON) errors.reason = `Alasan maksimal ${MAX_REASON} karakter.`;

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      date,
      name: str(raw.name) || undefined,
      activity,
      description: neutralizeFormula(description),
      start: start!,
      end,
      status,
      note: neutralizeFormula(note),
      reason: neutralizeFormula(reason),
    },
  };
}

/** Two intervals on one number line overlap (touching ends do not). */
export function intervalsOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export interface TodoInput {
  date: string;
  activity: string;
  description: string;
}

export function validateTodo(
  raw: unknown,
  activities: readonly Activity[],
  today: string,
): Validated<TodoInput> {
  const errors: FieldErrors = {};
  if (!isRecord(raw)) return { ok: false, errors: { form: "Data tidak valid." } };
  const date = str(raw.date) || today;
  if (!isIsoDate(date)) errors.date = "Tanggal tidak valid.";
  else if (date < today) {
    errors.date =
      "Tanggal rencana tidak boleh sebelum hari ini. Bila halaman ini terbuka sejak kemarin, muat ulang halaman dulu.";
  } else if (date > addDays(today, MAX_PLAN_DAYS_AHEAD)) {
    errors.date = `Tanggal rencana maksimal ${MAX_PLAN_DAYS_AHEAD} hari ke depan.`;
  }
  const activity = str(raw.activity);
  checkActivity(activity, activities, errors);
  const description = str(raw.description);
  if (!description) errors.description = "Tulis rencana pekerjaan.";
  else if (description.length > MAX_DESCRIPTION) {
    errors.description = `Rencana maksimal ${MAX_DESCRIPTION} karakter.`;
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { date, activity, description: neutralizeFormula(description) } };
}

export const MAX_AGENDA_TITLE = 200;
/** Seberapa jauh tenggat agenda boleh dibuat dari hari ini (sampai ujung jadwal tahunan). */
export const MAX_AGENDA_DAYS_AHEAD = 730;

export interface AgendaInput {
  title: string;
  activity: string;
  /** Tanggal mulai; sama dengan tenggat bila hanya satu tanggal. */
  start: string;
  due: string;
  output: string;
  /** Kata kunci penanggung jawab dipisah ";" (nama lengkap, "Division Head", atau "Analyst"). */
  owners: string;
}

/** Admin menambah agenda bertanggal ke tab Jadwal; masuk Hari ini / Minggu ini / Bulan ini / Mendatang menurut tanggalnya. */
export function validateAgenda(
  raw: unknown,
  activities: readonly Activity[],
  names: readonly string[],
  today: string,
): Validated<AgendaInput> {
  const errors: FieldErrors = {};
  if (!isRecord(raw)) return { ok: false, errors: { form: "Data tidak valid." } };
  const title = str(raw.title);
  if (!title) errors.title = "Tulis judul agenda.";
  else if (title.length > MAX_AGENDA_TITLE) errors.title = `Judul maksimal ${MAX_AGENDA_TITLE} karakter.`;
  const activity = str(raw.activity);
  checkActivity(activity, activities, errors);
  const due = str(raw.due);
  const start = str(raw.start) || due;
  if (!isIsoDate(due)) errors.due = "Tanggal tenggat tidak valid.";
  else if (due < today) errors.due = "Tenggat tidak boleh sebelum hari ini.";
  else if (due > addDays(today, MAX_AGENDA_DAYS_AHEAD)) errors.due = "Tenggat terlalu jauh.";
  if (!errors.due && !isIsoDate(start)) errors.start = "Tanggal mulai tidak valid.";
  else if (!errors.due && start > due) errors.start = "Tanggal mulai tidak boleh setelah tenggat.";
  const output = str(raw.output);
  if (output.length > MAX_DESCRIPTION) errors.output = `Output maksimal ${MAX_DESCRIPTION} karakter.`;
  const tokens = str(raw.owners).split(";").map((t) => t.trim()).filter(Boolean);
  const known = new Set(["division head", "analyst", ...names.map((n) => n.toLowerCase())]);
  if (tokens.length === 0) errors.owners = "Pilih penanggung jawab.";
  else if (tokens.some((t) => !known.has(t.toLowerCase()))) errors.owners = "Penanggung jawab tidak dikenal.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: { title: neutralizeFormula(title), activity, start, due, output: neutralizeFormula(output), owners: tokens.join(";") },
  };
}
