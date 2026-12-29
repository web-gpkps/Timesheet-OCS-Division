import { addDays, jakartaNow, weekdayOf } from "@/lib/time";

/**
 * Jam istirahat kantor: Senin-Kamis 12.00-13.00, Jumat 11.30-13.30 (Sabtu dan Minggu tidak ada).
 * Pekerjaan yang dicatat dengan timer tidak menghitung waktu di dalam jam istirahat, walau timernya masih berjalan.
 *
 * Berlaku untuk semua pekerjaan, termasuk catatan lama dan isian manual: jam istirahat tidak pernah dihitung sebagai jam kerja.
 * Hari tidak masuk (sakit, cuti, izin) dikecualikan oleh pemanggil karena jamnya memang jam kerja satu hari penuh.
 */

export interface BreakWindow {
  /** Detik sejak 00:00 WIB. */
  start: number;
  end: number;
}

const MON_THU: BreakWindow = { start: 12 * 3600, end: 13 * 3600 };
const FRIDAY: BreakWindow = { start: 11 * 3600 + 1800, end: 13 * 3600 + 1800 };

/** Jendela istirahat pada tanggal itu, atau null (akhir pekan). */
export function breakWindow(date: string): BreakWindow | null {
  const wd = weekdayOf(date);
  if (wd >= 1 && wd <= 4) return MON_THU;
  if (wd === 5) return FRIDAY;
  return null;
}

const HM = (secs: number): string => `${String(Math.floor(secs / 3600)).padStart(2, "0")}.${String(Math.floor((secs % 3600) / 60)).padStart(2, "0")}`;

/** Keterangan jam istirahat untuk tanggal itu; akhir pekan memakai jadwal Senin-Kamis. */
export function breakLabel(date: string): string {
  const win = weekdayOf(date) === 5 ? FRIDAY : MON_THU;
  return `${weekdayOf(date) === 5 ? "Jumat" : "Senin-Kamis"} ${HM(win.start)}-${HM(win.end)}`;
}

/** Apakah detik `secs` pada tanggal itu jatuh di dalam jam istirahat. */
export function inBreak(date: string, secs: number): boolean {
  const win = breakWindow(date);
  return !!win && secs >= win.start && secs < win.end;
}

/** Detik jam istirahat yang terlewati oleh pekerjaan yang mulai `startSecs` dan selesai `endSecs` pada tanggal yang sama. */
export function breakSecsWithin(date: string, startSecs: number, endSecs: number): number {
  const win = breakWindow(date);
  if (!win) return 0;
  // Melewati tengah malam: hanya bagian hari mulai yang dihitung di sini (istirahat hari berikutnya jauh sesudah jam 00 itu).
  const to = endSecs >= startSecs ? endSecs : 86_400;
  return Math.max(0, Math.min(to, win.end) - Math.max(startSecs, win.start));
}

/**
 * Potongan yang digambar di garis waktu untuk pekerjaan `a`–`b` (detik): terputus di rentang jam istirahat. Hanya untuk tampilan.
 * Pekerjaan di luar atau seluruhnya di dalam jam istirahat tidak dipotong (tetap utuh supaya tidak hilang dari garis waktu).
 */
export function spansAroundBreak(date: string, a: number, b: number): [number, number][] {
  const win = breakWindow(date);
  if (!win || b <= win.start || a >= win.end) return [[a, b]];
  const out: [number, number][] = [];
  if (a < win.start) out.push([a, win.start]);
  if (b > win.end) out.push([win.end, b]);
  return out.length > 0 ? out : [[a, b]];
}

/** Jam kerja (2 desimal): lama mulai sampai selesai dikurangi jam istirahat yang terlewati. */
export function workHours(date: string, startSecs: number, endSecs: number): number {
  const span = (((endSecs - startSecs) % 86_400) + 86_400) % 86_400;
  const net = Math.max(0, span - breakSecsWithin(date, startSecs, endSecs));
  return Math.round((net / 3600) * 100) / 100;
}

/** Milidetik jam istirahat di antara dua waktu (epoch), untuk jam berjalan. Maksimal tiga hari kalender. */
export function breakMsBetween(fromEpoch: number, toEpoch: number): number {
  if (toEpoch <= fromEpoch) return 0;
  let date = jakartaNow(fromEpoch).date;
  const lastDate = jakartaNow(toEpoch).date;
  let total = 0;
  for (let i = 0; i < 3 && date <= lastDate; i++, date = addDays(date, 1)) {
    const win = breakWindow(date);
    if (!win) continue;
    const midnight = Date.parse(`${date}T00:00:00+07:00`);
    const from = Math.max(fromEpoch, midnight + win.start * 1000);
    const to = Math.min(toEpoch, midnight + win.end * 1000);
    if (to > from) total += to - from;
  }
  return total;
}
