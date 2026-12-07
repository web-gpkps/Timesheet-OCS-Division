import "server-only";

import { readEntries, toViews } from "@/data/entries";
import { readAgenda } from "@/data/jadwal";
import { readMaster } from "@/data/master";
import { readTodos } from "@/data/todos";
import { dailyRange, holidaySet, monthEnd, monthStart, rangeReport, yearGrid } from "@/domain/report";
import { agendaInRange, lampiranA, lampiranB, planItems, ringkasanTahunan } from "./lampiran";
import { DAYS_SHORT_ID, MONTHS_SHORT_ID, formatDateLong, formatDateShort, formatHms, formatHours, isIsoDate, jakartaNow, monthName, monthOf, weekRange } from "@/lib/time";

/**
 * Isi laporan dalam bentuk netral (judul, angka utama, tabel berisi teks) untuk ekspor Word dan tampilan slide.
 * Angka dihitung oleh fungsi yang sama dengan halaman Rekap (`src/domain/report.ts`), jadi hasilnya identik.
 */

export const REPORT_PERIODS = [
  { key: "harian", label: "Harian" },
  { key: "mingguan", label: "Mingguan" },
  { key: "bulanan", label: "Bulanan" },
  { key: "tahunan", label: "Tahunan" },
] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number]["key"];

export interface ReportQuery {
  periode?: string;
  /** Tanggal acuan (YYYY-MM-DD) untuk laporan harian dan mingguan. */
  tanggal?: string;
  bulan?: string;
  tahun?: string;
}

export type Tone = "" | "miss" | "short" | "off";

export interface ReportTable {
  title: string;
  note?: string;
  head: string[];
  rows: string[][];
  /** Perataan per kolom: l = kiri, r = kanan, c = tengah. */
  align: ("l" | "r" | "c")[];
  /** Warna sel opsional (kelengkapan harian), sama bentuknya dengan `rows`. */
  tones?: Tone[][];
  /** Baris terakhir ditebalkan (baris total). */
  boldLast?: boolean;
  /** Bobot lebar kolom (lebih besar = lebih lebar); bawaan dihitung dari jumlah kolom. */
  weights?: number[];
  /** Tautan per sel (sejajar dengan `rows`); teks sel menjadi tautan yang bisa diklik. */
  hrefs?: (string[] | undefined)[][];
  /** Jumlah baris per slide PPT (bawaan 10); tabel bertulisan panjang memakai lebih sedikit. */
  perSlide?: number;
  /** Batas panjang teks per sel di PPT agar muat di slide. */
  textLimit?: number;
}

export interface ReportModel {
  periode: ReportPeriod;
  title: string;
  subtitle: string;
  kpis: { n: string; l: string; warn?: boolean }[];
  tables: ReportTable[];
  /** Untuk nama berkas, mis. "Laporan-Bulanan-OCS-2026-12". */
  filename: string;
  generated: string;
}

/** Angka biasa (rasio FTE). */
const h = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("id-ID");
const pct = (n: number | null): string => (n === null ? "—" : `${Math.round(n * 1000) / 10}%`);

export interface ReportPeriodInfo {
  periode: ReportPeriod;
  from: string;
  to: string;
  month: string;
  year: number;
  label: string;
}

export function parseReportQuery(query: ReportQuery): ReportPeriodInfo {
  const now = jakartaNow();
  const periode = REPORT_PERIODS.find((p) => p.key === query.periode)?.key ?? "bulanan";
  const date = isIsoDate(query.tanggal ?? "") ? query.tanggal! : now.date;
  const month = /^\d{4}-\d{2}$/.test(query.bulan ?? "") ? query.bulan! : monthOf(date);
  const year = /^\d{4}$/.test(query.tahun ?? "") ? Number(query.tahun) : Number(date.slice(0, 4));
  const [y, m] = month.split("-").map(Number);
  if (periode === "harian") return { periode, from: date, to: date, month: monthOf(date), year: Number(date.slice(0, 4)), label: formatDateLong(date) };
  if (periode === "mingguan") {
    const w = weekRange(date);
    return { periode, ...w, month: monthOf(w.from), year: Number(w.from.slice(0, 4)), label: `${formatDateShort(w.from)} – ${formatDateShort(w.to)}` };
  }
  if (periode === "bulanan") return { periode, from: monthStart(month), to: monthEnd(month), month, year: y!, label: `${monthName(m! - 1)} ${y}` };
  return { periode, from: `${year}-01-01`, to: `${year}-12-31`, month: `${year}-01`, year, label: String(year) };
}

export async function buildReport(query: ReportQuery): Promise<ReportModel> {
  const info = parseReportQuery(query);
  const { periode, from, to, month, year, label } = info;
  const now = jakartaNow();
  const [master, entries, todos, agenda] = await Promise.all([readMaster(), readEntries(), readTodos(), readAgenda()]);
  /** Dua versi data: desimal (dibulatkan 2 angka seperti di Sheet) dan tepat-ke-detik untuk kolom jam:menit:detik. */
  const views = toViews(entries, master.people, master.activities);
  const exactViews = views.map((e) =>
    e.startSecs !== null && e.endSecs !== null ? { ...e, hours: ((((e.endSecs - e.startSecs) % 86_400) + 86_400) % 86_400) / 3600 } : e,
  );
  const staff = master.people.filter((p) => p.active);
  const generated = `Dicetak ${formatDateLong(now.date)}`;
  const unit = "Customer Service Division (OCS), Direktorat Operasi, PT Gapura Angkasa";
  const exact = { exact: true };

  if (periode === "tahunan") {
    const grid = yearGrid(views, staff, year);
    const gridX = yearGrid(exactViews, staff, year, exact);
    const head = ["Nama", ...MONTHS_SHORT_ID, "Total", "Rata-rata / bulan"];
    const align = ["l", ...MONTHS_SHORT_ID.map(() => "c" as const), "c", "c"] as ("l" | "r" | "c")[];
    return {
      periode,
      title: `Laporan tahunan OCS, ${year}`,
      subtitle: `${unit}. Rata-rata dihitung dari bulan yang berisi data. Total seluruh tim sepanjang tahun: ${formatHours(grid.reduce((s, r) => s + r.total, 0))}.`,
      kpis: [],
      tables: [
        {
          title: `Jam kerja per bulan, ${year} (desimal)`,
          head,
          align,
          rows: grid.map((r) => [r.name, ...r.months.map((v) => (v ? h(v) : "·")), h(r.total), r.average === null ? "—" : h(r.average)]),
        },
        {
          title: `Jam kerja per bulan, ${year} (jam:menit:detik)`,
          head,
          align,
          rows: gridX.map((r) => [r.name, ...r.months.map((v) => (v ? formatHms(v) : "·")), formatHms(r.total), r.average === null ? "—" : formatHms(r.average)]),
        },
        ringkasanTahunan(agenda, planItems(views, todos, from, to), year, now.date),
      ],
      filename: `Laporan-Tahunan-OCS-${year}`,
      generated,
    };
  }

  const holidays = holidaySet(master.holidays);
  const r = rangeReport(views, staff, holidays, master.abk, master.groups, from, to);
  const x = rangeReport(exactViews, staff, holidays, master.abk, master.groups, from, to, exact);
  const monthly = periode === "bulanan";
  const title =
    periode === "harian" ? `Laporan harian OCS, ${label}` : periode === "mingguan" ? `Laporan mingguan OCS, ${label}` : `Laporan kinerja unit OCS, ${label}`;
  const workNote =
    periode === "harian"
      ? `Hari kerja: ${r.workdays === 0 ? "bukan hari kerja" : "1 hari"}.`
      : `Hari kerja ${monthly ? "bulan ini" : "dalam minggu itu"}: ${r.workdays} hari.`;

  /** Satu jumlah jam menjadi dua sel berdampingan: desimal, lalu jam:menit:detik. */
  const two = (dec: number, ex: number): string[] => [h(dec), formatHms(ex)];
  const heads = (name: string): string[] => [`${name} (desimal)`, `${name} (j:m:d)`];

  const allPeople = [...r.people, r.total];
  const allPeopleX = [...x.people, x.total];
  const tables: ReportTable[] = [
    {
      title: "Jam kerja per pegawai",
      head: ["Nama", ...heads("Jam tercatat"), ...heads(monthly ? "Jam efektif bulan" : "Jam efektif"), "Utilisasi", ...heads("Jam rencana kerja"), ...heads("Jam di luar rencana"), "Output selesai"],
      align: ["l", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r"],
      rows: allPeople.map((p, i) => {
        const q = allPeopleX[i]!;
        return [p.name, ...two(p.recorded, q.recorded), ...two(p.effective, q.effective), pct(p.utilisation), ...two(p.planned, q.planned), ...two(p.adhoc, q.adhoc), String(p.done)];
      }),
      boldLast: true,
    },
    monthly
      ? {
          title: "Jam per kelompok kegiatan",
          note: "Standar ABK dibaca dari Database (Laporan Direksi)",
          head: ["Kelompok", ...heads("Jam Div. Head"), ...heads("Jam Analyst"), ...heads("Total"), ...heads("Standar ABK Analyst / bulan"), ...heads("Selisih Analyst vs ABK")],
          align: ["l", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r"],
          rows: r.groups.map((g, i) => {
            const q = x.groups[i]!;
            return [
              g.group,
              ...two(g.head, q.head),
              ...two(g.analyst, q.analyst),
              ...two(g.total, q.total),
              ...(g.abk === null ? ["—", "—"] : two(g.abk, q.abk ?? g.abk)),
              ...(g.gap === null ? ["—", "—"] : two(g.gap, q.gap ?? g.gap)),
            ];
          }),
        }
      : {
          title: "Jam per kelompok kegiatan",
          head: ["Kelompok", ...heads("Jam Div. Head"), ...heads("Jam Analyst"), ...heads("Total")],
          align: ["l", "r", "r", "r", "r", "r", "r"],
          rows: r.groups.map((g, i) => {
            const q = x.groups[i]!;
            return [g.group, ...two(g.head, q.head), ...two(g.analyst, q.analyst), ...two(g.total, q.total)];
          }),
        },
  ];

  if (periode !== "harian") {
    const { days, totals } = dailyRange(views, staff, master.holidays, from, to, now.date);
    const { days: daysX, totals: totalsX } = dailyRange(exactViews, staff, master.holidays, from, to, now.date, exact);
    const missingCount = days.reduce((s, d) => s + d.missing.length, 0);
    const rows: string[][] = [];
    const tones: Tone[][] = [];
    days.forEach((d, i) => {
      const dx = daysX[i]!;
      const day = Number(d.date.slice(8));
      const cells: string[] = [`${DAYS_SHORT_ID[d.weekday]}, ${day} ${MONTHS_SHORT_ID[Number(d.date.slice(5, 7)) - 1]}${d.holiday ? " (libur)" : ""}`];
      const rowTones: Tone[] = [""];
      for (const p of staff) {
        const tone: Tone = !d.isWorkday ? "off" : d.missing.includes(p.name) ? "miss" : d.short.includes(p.name) ? "short" : "";
        if (d.hours[p.name]) cells.push(...two(d.hours[p.name]!, dx.hours[p.name] ?? d.hours[p.name]!));
        else {
          const text = !d.isWorkday ? "" : d.missing.includes(p.name) ? "kosong" : "0";
          cells.push(text, text);
        }
        rowTones.push(tone, tone);
      }
      rows.push(cells);
      tones.push(rowTones);
    });
    rows.push(["Total jam", ...staff.flatMap((p) => two(totals[p.name] ?? 0, totalsX[p.name] ?? 0))]);
    tones.push(["", ...staff.flatMap(() => ["", ""] as Tone[])]);
    tables.push({
      title: `Kelengkapan pengisian per hari, ${label}`,
      note: `${missingCount === 0 ? "Semua hari kerja terisi." : `${missingCount} hari kerja belum terisi (merah).`} Kuning: kurang dari jam efektif harian.`,
      head: ["Tanggal", ...staff.flatMap((p) => heads(p.name.split(" ")[0]!))],
      align: ["l", ...staff.flatMap(() => ["c", "c"] as ("l" | "r" | "c")[])],
      rows,
      tones,
      boldLast: true,
    });
  }

  tables.push(lampiranA(planItems(views, todos, from, to), label), lampiranB(agendaInRange(agenda, from, to), views, now.date, label));

  return {
    periode,
    title,
    subtitle: `${unit}. ${workNote}`,
    kpis: [
      { n: pct(r.planShare), l: "jam untuk rencana kerja" },
      { n: pct(r.adhocShare), l: "jam di luar rencana" },
      { n: String(r.doneCount), l: "output selesai" },
      { n: String(r.delayedCount), l: "pekerjaan tertunda", warn: r.delayedCount > 0 },
      { n: r.analystFte === null ? "—" : h(r.analystFte), l: `setara FTE Analyst (${h(r.analystHours)} jam = ${formatHms(x.analystHours)} ÷ ${r.workdays} hari × 6 jam)` },
    ],
    tables,
    filename:
      periode === "harian" ? `Laporan-Harian-OCS-${from}` : periode === "mingguan" ? `Laporan-Mingguan-OCS-${from}-sd-${to}` : `Laporan-Bulanan-OCS-${month}`,
    generated,
  };
}
