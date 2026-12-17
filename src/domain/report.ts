import type { EntryView, Holiday, Person } from "./types";
import { addDays, daysInMonth, monthOf, weekdayOf } from "@/lib/time";

/**
 * The manager's workbook computes its reports with spreadsheet formulas. These
 * functions reproduce them exactly (same inclusion rules, same rounding) so the web
 * pages and the sheet's own report tabs agree to the decimal.
 */

const roundCent = (n: number): number => Math.round(n * 100) / 100;
const roundSec = (n: number): number => Math.round(n * 3600) / 3600;

/** `exact`: pembulatan ke detik (untuk berkas unduhan), bukan ke 2 desimal jam seperti rumus di Sheet. */
export interface ReportOptions {
  exact?: boolean;
  /** Orang yang tidak diharapkan mengisi (akun nonaktif): tidak ditandai "kosong". */
  skipMissing?: ReadonlySet<string>;
}

/** Mon–Fri days in `[from, to]` that are not holidays — Excel's NETWORKDAYS. */
export function networkDays(from: string, to: string, holidays: ReadonlySet<string>): number {
  let count = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const wd = weekdayOf(d);
    if (wd !== 0 && wd !== 6 && !holidays.has(d)) count++;
  }
  return count;
}

export const holidaySet = (holidays: readonly Holiday[]): Set<string> =>
  new Set(holidays.map((h) => h.date));

export const monthStart = (month: string): string => `${month}-01`;
export const monthEnd = (month: string): string =>
  `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;

export const workdaysIn = (month: string, holidays: ReadonlySet<string>): number =>
  networkDays(monthStart(month), monthEnd(month), holidays);

/** Hours that count as work: finished timing, and not leave/sick. */
const worked = (e: EntryView): boolean => e.hours !== null && e.kind !== "Tidak bekerja";

export interface PersonMonth {
  name: string;
  recorded: number;
  effective: number;
  utilisation: number | null;
  planned: number;
  adhoc: number;
  done: number;
}

export interface GroupRow {
  group: string;
  head: number;
  analyst: number;
  total: number;
  abk: number | null;
  /** Analyst hours minus the ABK standard. */
  gap: number | null;
}

export interface RangeReport {
  workdays: number;
  people: PersonMonth[];
  total: PersonMonth;
  planShare: number | null;
  adhocShare: number | null;
  doneCount: number;
  delayedCount: number;
  analystHours: number;
  analystFte: number | null;
  groups: GroupRow[];
}

export interface MonthReport extends RangeReport {
  month: string;
}

/** Laporan untuk rentang tanggal bebas (harian, mingguan, bulanan) dengan aturan hitung yang sama. */
export function rangeReport(
  entries: readonly EntryView[],
  people: readonly Person[],
  holidays: ReadonlySet<string>,
  abk: Readonly<Record<string, number>>,
  groups: readonly string[],
  from: string,
  to: string,
  options: ReportOptions = {},
): RangeReport {
  const round2 = options.exact ? roundSec : roundCent;
  const inMonth = entries.filter((e) => e.date >= from && e.date <= to);
  const workdays = networkDays(from, to, holidays);

  const rows: PersonMonth[] = people
    .filter((p) => p.name)
    .map((p) => {
      const own = inMonth.filter((e) => e.name === p.name);
      const sum = (pred: (e: EntryView) => boolean) =>
        round2(own.filter((e) => e.hours !== null && pred(e)).reduce((s, e) => s + e.hours!, 0));
      const recorded = sum((e) => e.kind !== "Tidak bekerja");
      const leave = sum((e) => e.kind === "Tidak bekerja");
      const effective = round2(workdays * p.hoursPerDay - leave);
      return {
        name: p.name,
        recorded,
        effective,
        utilisation: effective === 0 ? null : recorded / effective,
        planned: sum((e) => e.kind === "Rencana kerja"),
        adhoc: sum((e) => e.kind === "Di luar rencana"),
        done: own.filter((e) => e.kind !== "Tidak bekerja" && e.status === "Selesai" && !e.superseded).length,
      };
    });

  const total: PersonMonth = rows.reduce(
    (t, r) => ({
      ...t,
      recorded: round2(t.recorded + r.recorded),
      effective: round2(t.effective + r.effective),
      planned: round2(t.planned + r.planned),
      adhoc: round2(t.adhoc + r.adhoc),
      done: t.done + r.done,
    }),
    { name: "Total OCS", recorded: 0, effective: 0, utilisation: null, planned: 0, adhoc: 0, done: 0 } as PersonMonth,
  );
  total.utilisation = total.effective === 0 ? null : total.recorded / total.effective;

  const hoursOf = (group: string, role: "Head" | "Analyst") =>
    round2(
      inMonth
        .filter((e) => worked(e) && e.group === group && e.jabatan.includes(role))
        .reduce((s, e) => s + e.hours!, 0),
    );
  const groupRows: GroupRow[] = groups
    .filter((g) => !g.startsWith("0"))
    .map((group) => {
      const head = hoursOf(group, "Head");
      const analyst = hoursOf(group, "Analyst");
      const standard = abk[group] ?? null;
      return {
        group,
        head,
        analyst,
        total: round2(head + analyst),
        abk: standard,
        gap: standard === null ? null : round2(analyst - standard),
      };
    });

  const analystHours = round2(
    inMonth.filter((e) => worked(e) && e.jabatan.includes("Analyst")).reduce((s, e) => s + e.hours!, 0),
  );

  return {
    workdays,
    people: rows,
    total,
    planShare: total.recorded === 0 ? null : total.planned / total.recorded,
    adhocShare: total.recorded === 0 ? null : total.adhoc / total.recorded,
    doneCount: total.done,
    delayedCount: inMonth.filter((e) => e.status === "Tertunda" && !e.superseded).length,
    analystHours,
    analystFte: workdays === 0 ? null : analystHours / (workdays * 6),
    groups: groupRows,
  };
}

export interface GroupEntryDetail {
  id: string;
  date: string;
  name: string;
  description: string;
  hours: number;
  status: string;
  /** Jam masuk kolom Div. Head (true) atau Analyst (false). */
  head: boolean;
}

export interface GroupActivityDetail {
  activity: string;
  head: number;
  analyst: number;
  total: number;
  entries: GroupEntryDetail[];
}

/**
 * Rincian di balik tabel "Jam per kelompok kegiatan": per kelompok, kegiatan-kegiatannya, dan di bawahnya
 * pekerjaan satu per satu. Memakai aturan yang sama dengan `rangeReport` (selesai dihitung, bukan cuti/izin,
 * jabatan Head atau Analyst), jadi jumlahnya sama dengan angka di tabel.
 */
export function groupDetails(
  entries: readonly EntryView[],
  from: string,
  to: string,
  options: ReportOptions = {},
): Record<string, GroupActivityDetail[]> {
  const round2 = options.exact ? roundSec : roundCent;
  const byGroup = new Map<string, Map<string, GroupEntryDetail[]>>();
  const counted = entries
    .filter((e) => e.date >= from && e.date <= to && worked(e) && (e.jabatan.includes("Head") || e.jabatan.includes("Analyst")))
    .sort((a, b) => (a.date === b.date ? (a.startSecs ?? 0) - (b.startSecs ?? 0) : a.date < b.date ? -1 : 1));
  for (const e of counted) {
    const acts = byGroup.get(e.group) ?? new Map<string, GroupEntryDetail[]>();
    const list = acts.get(e.activity) ?? [];
    list.push({
      id: e.id, date: e.date, name: e.name, description: e.description, hours: e.hours!, status: e.status,
      head: e.jabatan.includes("Head"),
    });
    acts.set(e.activity, list);
    byGroup.set(e.group, acts);
  }
  const out: Record<string, GroupActivityDetail[]> = {};
  for (const [group, acts] of byGroup) {
    out[group] = [...acts]
      .map(([activity, list]) => {
        const head = round2(list.filter((x) => x.head).reduce((s, x) => s + x.hours, 0));
        const analyst = round2(list.filter((x) => !x.head).reduce((s, x) => s + x.hours, 0));
        return { activity, head, analyst, total: round2(head + analyst), entries: list };
      })
      .sort((a, b) => b.total - a.total || a.activity.localeCompare(b.activity, "id"));
  }
  return out;
}

/** Satu pekerjaan di balik angka ringkasan (kartu) Laporan Direksi. */
export interface KpiRow {
  id: string;
  date: string;
  name: string;
  activity: string;
  description: string;
  /** Jam yang dikreditkan; null bila pekerjaan belum punya jam selesai. */
  hours: number | null;
  status: string;
  note: string;
}

export type KpiKey = "plan" | "adhoc" | "done" | "delayed" | "analyst";

/**
 * Daftar pekerjaan di balik tiap kartu ringkasan, memakai penyaring yang SAMA dengan `rangeReport`
 * (jumlah barisnya dan jamnya cocok dengan angka di kartu): rencana kerja dan di luar rencana = jam pegawai laporan,
 * output selesai = status Selesai pegawai laporan, tertunda = semua pekerjaan Tertunda di rentang, FTE = jam Analyst.
 */
export function kpiDetails(
  entries: readonly EntryView[],
  people: readonly { name: string }[],
  from: string,
  to: string,
): Record<KpiKey, KpiRow[]> {
  const names = new Set(people.map((p) => p.name).filter(Boolean));
  const inRange = entries
    .filter((e) => e.date >= from && e.date <= to)
    .sort((a, b) => (a.date === b.date ? (a.startSecs ?? 0) - (b.startSecs ?? 0) : a.date < b.date ? -1 : 1));
  const row = (e: EntryView): KpiRow => ({
    id: e.id, date: e.date, name: e.name, activity: e.activity, description: e.description,
    hours: e.hours, status: e.status, note: e.note,
  });
  const pick = (pred: (e: EntryView) => boolean): KpiRow[] => inRange.filter(pred).map(row);
  return {
    plan: pick((e) => names.has(e.name) && e.hours !== null && e.kind === "Rencana kerja"),
    adhoc: pick((e) => names.has(e.name) && e.hours !== null && e.kind === "Di luar rencana"),
    done: pick((e) => names.has(e.name) && e.kind !== "Tidak bekerja" && e.status === "Selesai" && !e.superseded),
    delayed: pick((e) => e.status === "Tertunda" && !e.superseded),
    analyst: pick((e) => worked(e) && e.jabatan.includes("Analyst")),
  };
}

export function monthReport(
  entries: readonly EntryView[],
  people: readonly Person[],
  holidays: ReadonlySet<string>,
  abk: Readonly<Record<string, number>>,
  groups: readonly string[],
  month: string,
): MonthReport {
  return { month, ...rangeReport(entries, people, holidays, abk, groups, monthStart(month), monthEnd(month)) };
}

/** A person in a report period, flagged when their account is switched off. */
export type PeriodPerson = Person & { inactive: boolean };

/**
 * Who a report for `period` (`YYYY-MM` or `YYYY`) is about: everyone active, plus anyone
 * switched off since who still recorded work in it, so historical hours stay in the
 * totals. The result can be passed straight to `monthReport`, `dailyGrid` and `yearGrid`.
 */
export function staffForPeriod(
  people: readonly Person[],
  entries: readonly { name: string; date: string }[],
  period: string,
): PeriodPerson[] {
  const recorded = new Set(entries.filter((e) => e.date.startsWith(period)).map((e) => e.name));
  return people
    .filter((p) => p.name && (p.active || recorded.has(p.name)))
    .map((p) => ({ ...p, inactive: !p.active }));
}

export interface DayRow {
  date: string;
  weekday: number;
  holiday: string | null;
  isWorkday: boolean;
  /** Hours per person name. */
  hours: Record<string, number>;
  /** Person names with nothing recorded on a past workday. */
  missing: string[];
  /** Person names who recorded something but under the daily reference. */
  short: string[];
}

export function dailyGrid(
  entries: readonly EntryView[],
  people: readonly Person[],
  holidays: readonly Holiday[],
  month: string,
  today: string,
  options: ReportOptions = {},
): { days: DayRow[]; totals: Record<string, number> } {
  return dailyRange(entries, people, holidays, monthStart(month), monthEnd(month), today, options);
}

/** Jam per hari per orang untuk rentang tanggal; hari kerja yang kosong ditandai bila sudah lewat. */
export function dailyRange(
  entries: readonly EntryView[],
  people: readonly Person[],
  holidays: readonly Holiday[],
  from: string,
  to: string,
  today: string,
  options: ReportOptions = {},
): { days: DayRow[]; totals: Record<string, number> } {
  const round2 = options.exact ? roundSec : roundCent;
  const holidayName = new Map(holidays.map((h) => [h.date, h.name]));
  const named = people.filter((p) => p.name);
  const days: DayRow[] = [];
  const totals: Record<string, number> = Object.fromEntries(named.map((p) => [p.name, 0]));

  for (let date = from; date <= to; date = addDays(date, 1)) {
    const weekday = weekdayOf(date);
    const holiday = holidayName.get(date) ?? null;
    const isWorkday = weekday !== 0 && weekday !== 6 && !holiday;
    const hours: Record<string, number> = {};
    const missing: string[] = [];
    const short: string[] = [];
    for (const p of named) {
      const own = entries.filter((e) => e.date === date && e.name === p.name);
      const h = round2(own.filter(worked).reduce((s, e) => s + e.hours!, 0));
      hours[p.name] = h;
      totals[p.name] = round2(totals[p.name]! + h);
      // Leave/sick counts as "filled in", unlike the workbook, which paints it red.
      if (isWorkday && date <= today) {
        if (own.length === 0) {
          // Inactive people are not expected to fill in the day.
          if (!options.skipMissing?.has(p.name)) missing.push(p.name);
        } else if (h > 0 && h < p.hoursPerDay) short.push(p.name);
      }
    }
    days.push({ date, weekday, holiday, isWorkday, hours, missing, short });
  }
  return { days, totals };
}

export interface YearRow {
  name: string;
  months: number[];
  total: number;
  average: number | null;
}

export function yearGrid(
  entries: readonly EntryView[],
  people: readonly Person[],
  year: number,
  options: ReportOptions = {},
): YearRow[] {
  const round2 = options.exact ? roundSec : roundCent;
  return people
    .filter((p) => p.name)
    .map((p) => {
      const months = Array.from({ length: 12 }, (_, m) => {
        const key = `${year}-${String(m + 1).padStart(2, "0")}`;
        return round2(
          entries
            .filter((e) => e.name === p.name && monthOf(e.date) === key && worked(e))
            .reduce((s, e) => s + e.hours!, 0),
        );
      });
      const total = round2(months.reduce((s, h) => s + h, 0));
      const active = months.filter((h) => h > 0).length;
      return { name: p.name, months, total, average: active === 0 ? null : total / active };
    });
}
