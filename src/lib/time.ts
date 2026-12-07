/**
 * Time handling. The server runs in UTC on Vercel, but every date and clock time the
 * team sees is Jakarta (WIB, UTC+7, no daylight saving), so conversions are explicit
 * rather than relying on the host's time zone.
 */

const WIB_OFFSET_MS = 7 * 3600 * 1000;
const DAY_MS = 86_400_000;
/** Google Sheets / Excel serial day 0. */
const SERIAL_EPOCH_UTC = Date.UTC(1899, 11, 30);

export interface JakartaNow {
  /** `YYYY-MM-DD` in WIB. */
  date: string;
  /** Seconds since 00:00 WIB. */
  secs: number;
  /** Real instant, ms since Unix epoch. */
  epoch: number;
}

export function jakartaNow(epoch: number = Date.now()): JakartaNow {
  const shifted = new Date(epoch + WIB_OFFSET_MS);
  const date = shifted.toISOString().slice(0, 10);
  const secs =
    shifted.getUTCHours() * 3600 + shifted.getUTCMinutes() * 60 + shifted.getUTCSeconds();
  return { date, secs, epoch };
}

export const todayJakarta = (): string => jakartaNow().date;

/** `YYYY-MM-DD` → Sheets serial day number. */
export function dateToSerial(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Math.round((Date.UTC(y!, m! - 1, d!) - SERIAL_EPOCH_UTC) / DAY_MS);
}

export function serialToDate(serial: number): string {
  return new Date(SERIAL_EPOCH_UTC + Math.floor(serial) * DAY_MS).toISOString().slice(0, 10);
}

/** Seconds since midnight → Sheets time fraction. */
export const secsToFraction = (secs: number): number => secs / 86_400;
export const fractionToSecs = (fraction: number): number =>
  Math.round((fraction - Math.floor(fraction)) * 86_400) % 86_400;

/** `HH:MM` or `HH:MM:SS` → seconds, or null when not a valid clock time. */
export function parseClock(text: string): number | null {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text.trim());
  if (!match) return null;
  const [h, m, s] = [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
  if (h > 23 || m > 59 || s > 59) return null;
  return h * 3600 + m * 60 + s;
}

export function formatClock(secs: number, withSeconds = false): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const hm = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  return withSeconds ? `${hm}:${String(s).padStart(2, "0")}` : hm;
}

/**
 * Duration in hours, rounded to two decimals — the same arithmetic as the sheet's
 * `ROUND(MOD(F-E,1)*24,2)`, so the app and the spreadsheet never disagree.
 */
export function durationHours(startSecs: number, endSecs: number): number {
  const span = (((endSecs - startSecs) % 86_400) + 86_400) % 86_400;
  return Math.round((span / 3600) * 100) / 100;
}

/** One format everywhere: `1 j 30 mnt`, `2 j`, `30 mnt`, `< 1 mnt`, `0 mnt`. */
export function formatHours(hours: number): string {
  const seconds = Math.round(hours * 3600);
  if (seconds <= 0) return "0 mnt";
  if (seconds < 60) return "< 1 mnt";
  const totalMinutes = Math.round(seconds / 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m} mnt`;
  return m === 0 ? `${h} j` : `${h} j ${m} mnt`;
}

/** Durasi jam:menit:detik, mis. 2.2583 jam menjadi "2:15:30". Negatif diberi tanda minus. */
export function formatHms(hours: number): string {
  const total = Math.round(Math.abs(hours) * 3600);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${hours < 0 && total > 0 ? "-" : ""}${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

const MONTHS_ID = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];
const DAYS_ID = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
export const DAYS_SHORT_ID = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
export const MONTHS_SHORT_ID = [
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
];

export const monthName = (monthIndex: number): string => MONTHS_ID[monthIndex] ?? "";

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
}

export function formatDateLong(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${DAYS_ID[weekdayOf(date)]}, ${d} ${MONTHS_ID[m! - 1]} ${y}`;
}

export function formatDateShort(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${d} ${MONTHS_SHORT_ID[m! - 1]} ${y}`;
}

export const isIsoDate = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  serialToDate(dateToSerial(value)) === value;

export const monthOf = (date: string): string => date.slice(0, 7);

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate();
}

export function addDays(date: string, days: number): string {
  return serialToDate(dateToSerial(date) + days);
}

/** Senin sampai Minggu dari minggu yang memuat `date`. */
export function weekRange(date: string): { from: string; to: string } {
  const from = addDays(date, -((weekdayOf(date) + 6) % 7));
  return { from, to: addDays(from, 6) };
}
