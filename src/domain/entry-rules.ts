import { intervalsOverlap } from "./validate";
import type { EntryStatus } from "./types";
import { dateToSerial, formatClock, formatDateShort } from "@/lib/time";

/**
 * Time rules for writing an entry. Pure, so they are tested without the Sheets layer.
 *
 * An entry that ends earlier on the clock than it starts crosses midnight (the sheet
 * computes its duration with `MOD(F-E,1)`), so every comparison here runs on one
 * absolute timeline of WIB seconds instead of "seconds since midnight".
 */

const DAY = 86_400;

/** The clock in WIB: a date and seconds since 00:00 (the shape of `jakartaNow()`). */
export interface Clock {
  date: string;
  secs: number;
}

export interface RuleError {
  field: "end" | "status";
  message: string;
}

/** Seconds on the shared WIB timeline. */
const instant = (date: string, secs: number): number => dateToSerial(date) * DAY + secs;

/** `[from, to)` on the timeline; `end === null` means still running. */
function span(date: string, start: number, end: number | null, now: Clock): [number, number] {
  const from = instant(date, start);
  if (end !== null) return [from, instant(date, end) + (end < start ? DAY : 0)];
  // A running entry occupies the clock up to "now" today. On a past day it never reached
  // "now", only the end of that day.
  if (date === now.date) return [from, Math.max(from + 1, instant(now.date, now.secs))];
  return [from, instant(date, 0) + DAY];
}

/**
 * Entry or correction as typed by a person. Refuses what cannot have happened yet and a
 * "Proses" that is not today's work.
 */
export function checkEntryTiming(
  input: { date: string; start: number; end: number | null },
  now: Clock,
): RuleError | null {
  if (input.end === null) {
    if (input.date !== now.date) {
      return {
        field: "status",
        message: "Status Proses hanya untuk pekerjaan hari ini. Isi jam selesai, lalu pilih Selesai atau Tertunda.",
      };
    }
    if (input.start > now.secs) {
      return { field: "status", message: "Jam mulai belum terjadi, jadi pekerjaan belum bisa berstatus Proses." };
    }
    return null;
  }
  const [, to] = span(input.date, input.start, input.end, now);
  if (to > instant(now.date, now.secs)) {
    return {
      field: "end",
      message:
        input.end < input.start
          ? "Jam selesai jatuh melewati tengah malam dan belum terjadi. Isi jam yang sudah lewat."
          : "Jam selesai belum terjadi. Isi jam yang sudah lewat.",
    };
  }
  return null;
}

/** What `findClash` needs to know about a stored entry. */
export interface Booked {
  id: string;
  name: string;
  date: string;
  startSecs: number | null;
  endSecs: number | null;
}

export interface Slot {
  /** Set when editing, so the entry does not clash with itself. */
  id?: string;
  name: string;
  date: string;
  start: number;
  end: number | null;
}

/** The first of the owner's entries that shares clock time with `candidate`, on any date. */
export function findClash<T extends Booked>(booked: readonly T[], candidate: Slot, now: Clock): T | undefined {
  const [from, to] = span(candidate.date, candidate.start, candidate.end, now);
  return booked.find((e) => {
    if (e.id === candidate.id || e.name !== candidate.name || e.startSecs === null) return false;
    const [eFrom, eTo] = span(e.date, e.startSecs, e.endSecs, now);
    return intervalsOverlap(from, to, eFrom, eTo);
  });
}

/** The owner's open work: started, no end, status Proses. */
export function findRunning<T extends Booked & { status: EntryStatus }>(
  entries: readonly T[],
  name: string,
  exceptId?: string,
): T | undefined {
  return entries.find(
    (e) => e.name === name && e.id !== exceptId && e.startSecs !== null && e.endSecs === null && e.status === "Proses",
  );
}

/** `08:00–09:30`, with the date added when the other entry is on another day. */
export function slotLabel(e: Booked, refDate: string): string {
  const range = `${formatClock(e.startSecs!)}–${e.endSecs === null ? "berjalan" : formatClock(e.endSecs)}`;
  return e.date === refDate ? range : `${formatDateShort(e.date)}, ${range}`;
}
