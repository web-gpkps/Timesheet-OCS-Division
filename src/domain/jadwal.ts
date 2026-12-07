/**
 * Jadwal agenda (tab `Jadwal`): aturan murni tanpa akses Sheet, supaya bisa diuji dan dipakai
 * di server maupun browser. Semua tanggal berupa `YYYY-MM-DD` (WIB).
 */
import { addDays, daysInMonth, monthOf, weekdayOf } from "@/lib/time";
import type { Activity } from "./types";

export type AgendaStatus = "Belum" | "Berjalan" | "Selesai" | "Tunda" | "Batal";
export const AGENDA_STATUSES: readonly AgendaStatus[] = ["Belum", "Berjalan", "Selesai", "Tunda", "Batal"];

export interface Agenda {
  id: string;
  /** Sama dengan `due` untuk agenda satu tanggal; lebih awal untuk agenda berperiode. */
  start: string;
  due: string;
  code: string;
  title: string;
  /** Bab (kelompok Rencana Kerja), mis. "8. KPI, Pelaporan & Review". */
  bab: string;
  /** Sub kegiatan, mis. "Forum CX", "KPI CX", atau nama kegiatan di tab Kegiatan. */
  sub: string;
  output: string;
  pic: string;
  /** Kata kunci dipisah `;`: "Division Head", "Analyst", atau nama lengkap. */
  owners: string;
  status: AgendaStatus;
  doneDate: string;
  link: string;
  note: string;
  /** "H-2,H-1,H" | "Sekali" | "-" (dipakai skrip pengingat email). */
  reminder: string;
  source: string;
  /** Baris 1-based di sheet; hanya berlaku untuk pembacaan itu. */
  row: number;
}

export const isPeriod = (a: Pick<Agenda, "start" | "due">): boolean => a.start < a.due;
export const isOpen = (a: Pick<Agenda, "status">): boolean =>
  a.status === "Belum" || a.status === "Berjalan" || a.status === "Tunda";

export interface PersonRef {
  name: string;
  jabatan: string;
}

/** Apakah agenda ini milik `person` menurut kolom Penanggung jawab. */
export function ownedBy(agenda: Pick<Agenda, "owners">, person: PersonRef): boolean {
  return agenda.owners
    .split(";")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .some((token) => {
      if (token === "division head" || token === "head") return /head/i.test(person.jabatan);
      if (token === "analyst") return /analyst/i.test(person.jabatan);
      return token === person.name.toLowerCase();
    });
}

/** Senin sampai Minggu dari pekan yang memuat `date`. */
export function weekRange(date: string): { start: string; end: string } {
  const back = (weekdayOf(date) + 6) % 7; // Senin = 0
  const start = addDays(date, -back);
  return { start, end: addDays(start, 6) };
}

/**
 * Bagian minimal agenda yang dipakai untuk menempatkannya pada jendela waktu.
 * `series` = bagian dari rangkaian bulanan (lihat `monthlySeriesIds`): setelah Selesai ia tetap terlihat (abu-abu) sampai bulannya lewat.
 */
export type Schedulable = Pick<Agenda, "id" | "start" | "due" | "status"> & { series?: boolean };

/** Rangkaian bulanan minimal selama ini (6 bulan berurutan); di bawah itu dianggap bukan rutin bulanan. */
export const MONTHLY_SERIES_MIN = 6;

/**
 * Agenda yang berulang tiap bulan (satu baris per bulan, kode dan judul sama, bulan berurutan tanpa celah)
 * dikenali dari datanya sendiri di tab Jadwal; tidak perlu kolom tambahan. Triwulanan dan semesteran
 * (bulan tidak berurutan) sengaja tidak masuk: mereka agenda bertanggal biasa.
 */
export function monthlySeriesIds(list: readonly Pick<Agenda, "id" | "code" | "title" | "due">[]): Set<string> {
  const groups = new Map<string, Pick<Agenda, "id" | "due">[]>();
  for (const a of list) {
    const key = `${a.code}|${a.title}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(a);
  }
  const ids = new Set<string>();
  const monthIndex = (d: string): number => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
  for (const rows of groups.values()) {
    const months = [...new Set(rows.map((r) => monthIndex(r.due)))].sort((x, y) => x - y);
    // Terpanjang berurutan; bila rangkaian putus (mis. 2027 lalu 2028) tiap potongan dinilai sendiri.
    let run: number[] = [];
    const flush = () => {
      if (run.length >= MONTHLY_SERIES_MIN) for (const r of rows) if (run.includes(monthIndex(r.due))) ids.add(r.id);
      run = [];
    };
    for (const m of months) {
      if (run.length && m !== run[run.length - 1]! + 1) flush();
      run.push(m);
    }
    flush();
  }
  return ids;
}

export interface AgendaWindows<T extends Schedulable = Agenda> {
  terlambat: T[];
  hariIni: T[];
  mingguIni: T[];
  /** Sisa bulan kalender berjalan yang belum masuk Hari ini atau Minggu ini. */
  bulanIni: T[];
  /** Mulai setelah bulan berjalan sampai akhir tahun jadwal. */
  mendatang: T[];
}

const byDue = (a: Schedulable, b: Schedulable): number =>
  a.due.localeCompare(b.due) || a.start.localeCompare(b.start) || a.id.localeCompare(b.id);

/** Hari terakhir bulan kalender yang memuat `date`. */
export function monthEnd(date: string): string {
  return `${monthOf(date)}-${String(daysInMonth(monthOf(date))).padStart(2, "0")}`;
}

/** Yang masih terbuka lebih dulu, yang sudah Selesai (abu-abu) di bawahnya; di dalamnya urut tenggat. */
const openFirst = (a: Schedulable, b: Schedulable): number => Number(a.status === "Selesai") - Number(b.status === "Selesai") || byDue(a, b);

/**
 * Jendela waktu tampilan dashboard. Batal tidak ikut. Satu agenda hanya masuk satu jendela (tab terdekat),
 * dicek berurutan: Terlambat (tampil di Hari ini, merah muda), Hari ini, Minggu ini, Bulan ini, lalu Mendatang.
 * Agenda Selesai hanya tampil di menu Selesai, kecuali anggota rangkaian bulanan (`series`) dengan tenggat di
 * bulan berjalan: ia tetap di jendelanya (abu-abu, dicoret) sampai bulan berganti.
 */
export function agendaWindows<T extends Schedulable>(list: readonly T[], today: string): AgendaWindows<T> {
  const week = weekRange(today);
  const endOfMonth = monthEnd(today);
  const terlambat: T[] = [];
  const hariIni: T[] = [];
  const mingguIni: T[] = [];
  const bulanIni: T[] = [];
  const mendatang: T[] = [];
  for (const a of list) {
    const open = isOpen(a);
    const sticky = a.series === true && a.status === "Selesai" && monthOf(a.due) === monthOf(today);
    if (!open && !sticky) continue;
    if (open && a.due < today) terlambat.push(a);
    else if (a.due === today || a.start === today || (a.status === "Berjalan" && a.start <= today)) hariIni.push(a);
    else if (a.start <= week.end && a.due >= week.start) mingguIni.push(a);
    else if (a.start <= endOfMonth) bulanIni.push(a);
    else mendatang.push(a);
  }
  return {
    terlambat: terlambat.sort(byDue),
    hariIni: hariIni.sort(openFirst),
    mingguIni: mingguIni.sort(openFirst),
    bulanIni: bulanIni.sort(openFirst),
    mendatang: mendatang.sort(byDue),
  };
}

/** Kunci periode centang rutin: tanggal untuk Harian, tanggal Senin pekan itu untuk Mingguan. */
export function routinePeriod(frequency: RoutineKind, date: string): string {
  return frequency === "Harian" ? date : weekRange(date).start;
}

export type RoutineKind = "Harian" | "Mingguan";

export interface Routine {
  name: string;
  code: string;
  description: string;
  frequency: RoutineKind;
  /** Sudah dicentang selesai oleh pengguna ini pada periode berjalan (hari ini / pekan ini). */
  done?: boolean;
}

/**
 * Kegiatan rutin dihitung dari kolom Frekuensi di tab Kegiatan (tanpa baris per hari).
 * Kegiatan kelompok "Div. Head" hanya untuk Division Head.
 */
export function routinesFor(person: PersonRef, activities: readonly Activity[]): Routine[] {
  const isHead = /head/i.test(person.jabatan);
  return activities
    .filter((a) => a.frequency === "Harian" || a.frequency === "Mingguan")
    .filter((a) => isHead || !/div\.?\s*head/i.test(a.group))
    .map((a) => ({
      name: a.name,
      code: a.code,
      description: a.description || a.name,
      frequency: a.frequency as RoutineKind,
    }));
}

/** Selisih hari kalender `to` - `from` (positif bila `to` setelah `from`). */
export function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return Math.round((Date.UTC(ty!, tm! - 1, td!) - Date.UTC(fy!, fm! - 1, fd!)) / 86_400_000);
}

/** Teks tenggat untuk daftar: "Hari ini", "Besok", "3 hari lagi", "Lewat 2 hari". */
export function dueLabel(due: string, today: string): string {
  const d = daysBetween(today, due);
  if (d === 0) return "Hari ini";
  if (d === 1) return "Besok";
  if (d > 1) return `${d} hari lagi`;
  return `Lewat ${-d} hari`;
}
