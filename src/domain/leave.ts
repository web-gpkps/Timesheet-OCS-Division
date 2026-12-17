import { addDays, isIsoDate, weekdayOf } from "@/lib/time";
import { MAX_NOTE, MIN_ENTRY_DATE, neutralizeFormula, type Validated } from "./validate";

/** Alasan tidak bekerja yang bisa dipilih di menu "Tidak masuk". Disimpan sebagai uraian pekerjaan berjenis "Tidak bekerja". */
export const LEAVE_REASONS = ["Sakit", "Cuti", "Izin"] as const;
export type LeaveReason = (typeof LEAVE_REASONS)[number];

/** Rentang terpanjang sekali tandai (hari kalender): cukup untuk sakit atau cuti sebulan penuh. */
export const MAX_LEAVE_SPAN_DAYS = 31;

export interface LeaveInput {
  from: string;
  to: string;
  reason: LeaveReason;
  note: string;
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

export function validateLeave(raw: unknown, today: string): Validated<LeaveInput> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, errors: { form: "Data tidak valid." } };
  const r = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const from = str(r.from);
  const to = str(r.to) || from;
  if (!isIsoDate(from)) errors.from = "Tanggal mulai tidak valid.";
  else if (from < MIN_ENTRY_DATE) errors.from = "Tanggal tidak boleh sebelum 1 Januari 2020.";
  if (!isIsoDate(to)) errors.to = "Tanggal akhir tidak valid.";
  else if (to > today) errors.to = "Tanggal akhir tidak boleh di masa depan. Pilih sampai hari ini.";
  if (!errors.from && !errors.to) {
    if (to < from) errors.to = "Tanggal akhir lebih awal dari tanggal mulai.";
    else if (addDays(from, MAX_LEAVE_SPAN_DAYS - 1) < to) errors.to = `Maksimal ${MAX_LEAVE_SPAN_DAYS} hari sekali tandai.`;
  }
  const reason = str(r.reason) as LeaveReason;
  if (!LEAVE_REASONS.includes(reason)) errors.reason = "Pilih alasannya: Sakit, Cuti, atau Izin.";
  const note = str(r.note);
  if (note.length > MAX_NOTE) errors.note = `Catatan maksimal ${MAX_NOTE} karakter.`;
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { from, to, reason, note: neutralizeFormula(note) } };
}

/** Hari kerja (Senin–Jumat, bukan libur) dalam rentang yang belum ditandai tidak masuk. Sabtu, Minggu, dan libur memang tidak dihitung. */
export function leaveWorkdays(from: string, to: string, holidays: ReadonlySet<string>, alreadyOff: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const wd = weekdayOf(d);
    if (wd !== 0 && wd !== 6 && !holidays.has(d) && !alreadyOff.has(d)) out.push(d);
  }
  return out;
}
