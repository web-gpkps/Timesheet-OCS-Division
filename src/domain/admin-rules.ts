import { isIsoDate } from "@/lib/time";
import type { TodoStatus } from "./types";

/** A refused value and the form column it belongs to (keys match what the dialogs render). */
export interface FieldIssue {
  field: string;
  message: string;
}

const issue = (field: string, message: string): FieldIssue => ({ field, message });

export function checkPersonFields(input: {
  name: string;
  jabatan: string;
  hoursPerDay: number;
}): FieldIssue | null {
  if (!input.name || input.name.length > 60) return issue("name", "Nama wajib diisi (maksimal 60 karakter).");
  if (!input.jabatan) return issue("jabatan", "Jabatan wajib diisi.");
  if (!Number.isFinite(input.hoursPerDay) || input.hoursPerDay < 1 || input.hoursPerDay > 12) {
    return issue("hoursPerDay", "Jam efektif per hari harus antara 1 dan 12.");
  }
  // The workbook's report formulas look for "Head" / "Analyst" in the job title.
  if (!/head|analyst/i.test(input.jabatan)) {
    return issue("jabatan", "Jabatan harus memuat kata “Head” atau “Analyst” agar laporan menghitungnya dengan benar.");
  }
  return null;
}

/** `name` and `code` arrive trimmed, `code` upper-cased. */
export function checkActivityFields(input: { name: string; code: string }): FieldIssue | null {
  if (!input.name || input.name.length > 80) return issue("name", "Nama kegiatan wajib diisi (maksimal 80 karakter).");
  if (!/^[A-Z]\d{2}$/.test(input.code)) {
    return issue("code", "Kode harus satu huruf dan dua angka, contoh K48 atau X07.");
  }
  return null;
}

export const HOLIDAY_YEAR_MIN = 2020;
export const HOLIDAY_YEAR_MAX = 2100;
export const MAX_HOLIDAY_NAME = 100;

export function checkHolidayFields(input: { date: string; name: string; kind: string }): FieldIssue | null {
  if (!isIsoDate(input.date)) return issue("date", "Tanggal tidak valid.");
  const year = Number(input.date.slice(0, 4));
  if (year < HOLIDAY_YEAR_MIN || year > HOLIDAY_YEAR_MAX) {
    return issue("date", `Tahun libur harus antara ${HOLIDAY_YEAR_MIN} dan ${HOLIDAY_YEAR_MAX}.`);
  }
  const name = input.name.trim();
  if (!name) return issue("name", "Keterangan wajib diisi.");
  if (name.length > MAX_HOLIDAY_NAME) return issue("name", `Keterangan maksimal ${MAX_HOLIDAY_NAME} karakter.`);
  if (input.kind !== "Libur nasional" && input.kind !== "Cuti bersama") return issue("kind", "Pilih jenis libur.");
  return null;
}

/**
 * Whether an activity is still referenced: by any entry, or by a plan that is still open
 * (Belum / Berjalan). Callers must pass freshly read rows, because the answer deletes data.
 */
export function activityInUse(
  name: string,
  entries: readonly { activity: string }[],
  todos: readonly { activity: string; status: TodoStatus }[],
): "entries" | "todos" | null {
  if (entries.some((e) => e.activity === name)) return "entries";
  if (todos.some((t) => t.activity === name && (t.status === "Belum" || t.status === "Berjalan"))) return "todos";
  return null;
}
