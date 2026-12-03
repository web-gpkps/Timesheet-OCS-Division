import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { PrintButton } from "@/components/PrintButton";
import { readEntries, toViews } from "@/data/entries";
import { readMaster } from "@/data/master";
import { type DayRow, type PeriodPerson, dailyGrid, holidaySet, monthReport, staffForPeriod, yearGrid } from "@/domain/report";
import { requireManager } from "@/lib/auth";
import { shortNames } from "@/lib/names";
import {
  DAYS_SHORT_ID,
  MONTHS_SHORT_ID,
  formatHours,
  jakartaNow,
  monthName,
  monthOf,
} from "@/lib/time";

export const dynamic = "force-dynamic";

type Search = Promise<{ tab?: string; bulan?: string; tahun?: string }>;
const TABS = [
  { key: "laporan", label: "Laporan Direksi" },
  { key: "harian", label: "Kelengkapan harian" },
  { key: "tahunan", label: "Rekap tahunan" },
] as const;

// Judul dokumen membedakan tab, supaya pembaca layar dan riwayat peramban tahu tab mana yang terbuka.
export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  const { tab } = await searchParams;
  return { title: `${(TABS.find((t) => t.key === tab) ?? TABS[0]).label} · Rekap dan laporan` };
}

const h = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("id-ID");
const pct = (n: number | null): string => (n === null ? "—" : `${(Math.round(n * 1000) / 10).toLocaleString("id-ID")}%`);

const MIN_YEAR = 2020;
const MAX_YEAR = 2100;
// Parameter di luar jangkauan jatuh ke periode berjalan, bukan ke angka janggal (bulan 13, tahun 9999).
const validMonth = (value: string | undefined): value is string => {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value ?? "");
  return m !== null && Number(m[1]) >= MIN_YEAR && Number(m[1]) <= MAX_YEAR;
};
const validYear = (value: string | undefined): value is string =>
  /^\d{4}$/.test(value ?? "") && Number(value) >= MIN_YEAR && Number(value) <= MAX_YEAR;

export default async function ReportPage({ searchParams }: { searchParams: Search }) {
  // Auth dan data berjalan bersamaan; redirect dari requireManager tetap menang karena Promise.all menolak lebih dulu.
  const [user, query, master, entries] = await Promise.all([requireManager(), searchParams, readMaster(), readEntries()]);
  const now = jakartaNow();
  const tab = TABS.find((t) => t.key === query.tab)?.key ?? "laporan";
  const month = validMonth(query.bulan) ? query.bulan : monthOf(now.date);
  const year = validYear(query.tahun) ? Number(query.tahun) : Number(month.slice(0, 4));

  const views = toViews(entries, master.people, master.activities);
  const holidays = holidaySet(master.holidays);
  // Tiap tab memakai pegawai menurut periodenya sendiri: yang sudah nonaktif tetap ikut bila punya jam di periode itu.
  const monthStaff = staffForPeriod(master.people, entries, month);
  const yearStaff = staffForPeriod(master.people, entries, String(year));
  const [y, m] = month.split("-").map(Number);

  return (
    <AppShell user={user} active="report">
      <div className="page-head">
        <div>
          <h1>Rekap dan laporan</h1>
          <p>Dihitung dengan aturan yang sama seperti sheet Laporan Direksi, Rekap Harian, dan Rekap Tahunan.</p>
        </div>
        <PrintButton />
      </div>

      <nav className="tabs no-print" aria-label="Jenis laporan">
        {TABS.map((t) => (
          <Link key={t.key} href={`/rekap?tab=${t.key}&bulan=${month}`} prefetch aria-current={tab === t.key ? "page" : undefined}>
            {t.label}
          </Link>
        ))}
      </nav>

      <form className="filters no-print" method="get">
        <input type="hidden" name="tab" value={tab} />
        {tab === "tahunan" ? (
          <div className="field">
            <label><span>Tahun</span><input type="number" name="tahun" defaultValue={year} min={MIN_YEAR} max={MAX_YEAR} /></label>
          </div>
        ) : (
          <div className="field">
            <label><span>Bulan</span><input type="month" name="bulan" defaultValue={month} min={`${MIN_YEAR}-01`} max={`${MAX_YEAR}-12`} /></label>
          </div>
        )}
        <button className="btn">Tampilkan</button>
      </form>

      {tab === "laporan" && <MonthlyReport month={month} title={`${monthName(m! - 1)} ${y}`} views={views} staff={monthStaff} holidays={holidays} abk={master.abk} groups={master.groups} />}
      {tab === "harian" && <DailyCompleteness month={month} title={`${monthName(m! - 1)} ${y}`} views={views} staff={monthStaff} master={master} today={now.date} />}
      {tab === "tahunan" && <YearTable year={year} views={views} staff={yearStaff} />}
    </AppShell>
  );
}

type Views = ReturnType<typeof toViews>;
type Staff = PeriodPerson[];

const INACTIVE = " (nonaktif)";

function MonthlyReport({
  month, title, views, staff, holidays, abk, groups,
}: {
  month: string; title: string; views: Views; staff: Staff; holidays: Set<string>;
  abk: Record<string, number>; groups: string[];
}) {
  const r = monthReport(views, staff, holidays, abk, groups, month);
  const inactive = new Set(staff.filter((p) => p.inactive).map((p) => p.name));
  return (
    <div className="stack">
      <div>
        <h2 className="sign" style={{ fontSize: 28 }}>Laporan kinerja unit OCS, {title}</h2>
        <p className="note">Customer Service Division (OCS), Direktorat Operasi, PT Gapura Angkasa. Hari kerja bulan ini: {r.workdays} hari.</p>
        {inactive.size > 0 && (
          <p className="note">Pegawai nonaktif yang mencatat pekerjaan bulan ini tetap dihitung, supaya jam yang benar-benar terjadi tidak hilang dari laporan.</p>
        )}
      </div>

      <div className="kpis">
        <div className="kpi"><div className="n">{pct(r.planShare)}</div><div className="l">jam untuk rencana kerja</div></div>
        <div className="kpi"><div className="n">{pct(r.adhocShare)}</div><div className="l">jam di luar rencana</div></div>
        <div className="kpi"><div className="n">{r.doneCount}</div><div className="l">output selesai</div></div>
        <div className={`kpi${r.delayedCount ? " warn" : ""}`}><div className="n">{r.delayedCount}</div><div className="l">pekerjaan tertunda</div></div>
        <div className="kpi"><div className="n">{r.analystFte === null ? "—" : h(r.analystFte)}</div><div className="l">setara FTE Analyst ({h(r.analystHours)} jam ÷ {r.workdays} hari × 6 jam)</div></div>
      </div>

      <section className="panel">
        <header><h2>Jam kerja per pegawai</h2></header>
        <div className="scroll" role="region" aria-label="Tabel jam kerja per pegawai">
          <table className="t">
            <caption className="sr-only">Jam kerja per pegawai, {title}</caption>
            <thead>
              <tr><th>Nama</th><th className="num">Jam tercatat</th><th className="num">Jam efektif bulan</th><th className="num">Utilisasi</th><th className="num">Jam rencana kerja</th><th className="num">Jam di luar rencana</th><th className="num">Output selesai</th></tr>
            </thead>
            <tbody>
              {[...r.people, r.total].map((p, i, all) => (
                <tr key={p.name} style={i === all.length - 1 ? { fontWeight: 700 } : undefined}>
                  <td>{p.name}{inactive.has(p.name) && <span className="sub">{INACTIVE}</span>}</td>
                  <td className="num">{h(p.recorded)}</td>
                  <td className="num">{h(p.effective)}</td>
                  <td className="num">{pct(p.utilisation)}</td>
                  <td className="num">{h(p.planned)}</td>
                  <td className="num">{h(p.adhoc)}</td>
                  <td className="num">{p.done}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <header><h2>Jam per kelompok kegiatan</h2><span className="note">Standar ABK dibaca dari sheet Laporan Direksi</span></header>
        <div className="scroll" role="region" aria-label="Tabel jam per kelompok kegiatan">
          <table className="t">
            <caption className="sr-only">Jam per kelompok kegiatan, {title}</caption>
            <thead>
              <tr><th>Kelompok</th><th className="num">Jam Div. Head</th><th className="num">Jam Analyst</th><th className="num">Total</th><th className="num">Standar ABK Analyst / bulan</th><th className="num">Selisih Analyst vs ABK</th></tr>
            </thead>
            <tbody>
              {r.groups.map((g) => (
                <tr key={g.group}>
                  <td>{g.group}</td>
                  <td className="num">{h(g.head)}</td>
                  <td className="num">{h(g.analyst)}</td>
                  <td className="num">{h(g.total)}</td>
                  <td className="num">{g.abk === null ? "—" : h(g.abk)}</td>
                  <td className={`num ${g.gap !== null && g.gap < 0 ? "neg" : "pos"}`}>{g.gap === null ? "—" : h(g.gap)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

interface DayCell { cls: string; text: string; flag?: string }

/**
 * Isi satu sel Kelengkapan harian. Hari yang belum lewat tidak dinilai (hari ini baru lewat
 * setelah tengah malam), dan pegawai nonaktif tidak dianggap kosong. Rumus ada di report.ts;
 * di sini hanya cara menampilkannya.
 */
function dayCell(d: DayRow, p: PeriodPerson, today: string): DayCell {
  const hours = d.hours[p.name] ?? 0;
  if (!d.isWorkday) return { cls: "off", text: hours ? h(hours) : "" };
  if (hours) {
    const under = d.date < today && d.short.includes(p.name);
    return under ? { cls: "short", text: h(hours), flag: "kurang" } : { cls: "", text: h(hours) };
  }
  if (d.date > today) return { cls: "", text: "" };
  if (p.inactive) return { cls: "", text: "—" };
  if (d.missing.includes(p.name)) return d.date === today ? { cls: "", text: "belum" } : { cls: "miss", text: "kosong" };
  return { cls: "", text: "0" };
}

function DailyCompleteness({
  month, title, views, staff, master, today,
}: {
  month: string; title: string; views: Views; staff: Staff;
  master: Awaited<ReturnType<typeof readMaster>>; today: string;
}) {
  const skipMissing = new Set(staff.filter((p) => p.inactive).map((p) => p.name));
  const { days, totals } = dailyGrid(views, staff, master.holidays, month, today, { skipMissing });
  const cells = days.map((d) => staff.map((p) => dayCell(d, p, today)));
  // Dihitung dari sel yang benar-benar merah, supaya angka di header sama dengan yang terlihat.
  const missingCount = cells.reduce((s, row) => s + row.filter((c) => c.cls === "miss").length, 0);
  const labels = shortNames(staff.map((p) => p.name));
  return (
    <section className="panel">
      <header><h2>Kelengkapan pengisian, {title}</h2></header>
      <p className="note" style={{ padding: "10px 18px 12px" }}>
        {missingCount === 0 ? "Semua hari kerja yang sudah lewat terisi." : `${missingCount} hari kerja belum terisi (merah, tertulis “kosong”).`}{" "}
        Kuning: kurang dari jam efektif harian (tertulis “kurang”). Hari ini dan hari berikutnya belum dinilai.
      </p>
      <div className="scroll" role="region" aria-label="Tabel kelengkapan pengisian harian">
        <table className="t grid">
          <caption className="sr-only">Jam kerja per pegawai per hari, {title}</caption>
          <thead>
            <tr>
              <th className="date">Tanggal</th>
              {staff.map((p) => (
                <th key={p.name}>
                  <span aria-hidden="true">{labels.get(p.name) ?? p.name}</span>
                  <span className="sr-only">{p.name}</span>
                  {p.inactive && <span className="sub">{INACTIVE}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {days.map((d, i) => {
              const day = Number(d.date.slice(8));
              return (
                <tr key={d.date}>
                  <td className="date">
                    {DAYS_SHORT_ID[d.weekday]}, {day} {MONTHS_SHORT_ID[Number(d.date.slice(5, 7)) - 1]}
                    {d.holiday && <>{" "}<span className="sub hol">{d.holiday}</span></>}
                  </td>
                  {cells[i]!.map((c, j) => (
                    <td key={staff[j]!.name} className={c.cls || undefined}>
                      {c.text}
                      {c.flag && <span className="flag">{c.flag}</span>}
                    </td>
                  ))}
                </tr>
              );
            })}
            <tr style={{ fontWeight: 700 }}>
              <td className="date">Total jam</td>
              {staff.map((p) => <td key={p.name}>{h(totals[p.name] ?? 0)}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

function YearTable({ year, views, staff }: { year: number; views: Views; staff: Staff }) {
  const rows = yearGrid(views, staff, year);
  const inactive = new Set(staff.filter((p) => p.inactive).map((p) => p.name));
  return (
    <section className="panel">
      <header><h2>Jam kerja per bulan, {year}</h2><span className="note">Rata-rata dihitung dari bulan yang berisi data.</span></header>
      <div className="scroll" role="region" aria-label="Tabel jam kerja per bulan">
        <table className="t grid">
          <caption className="sr-only">Jam kerja per pegawai per bulan, {year}</caption>
          <thead>
            <tr>
              <th className="date">Nama</th>
              {MONTHS_SHORT_ID.map((mm) => <th key={mm}>{mm}</th>)}
              <th>Total</th><th>Rata-rata / bulan</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td className="date">{r.name}{inactive.has(r.name) && <span className="sub">{INACTIVE}</span>}</td>
                {r.months.map((v, i) => <td key={i}>{v ? h(v) : "·"}</td>)}
                <td style={{ fontWeight: 700 }}>{h(r.total)}</td>
                <td>{r.average === null ? "—" : h(r.average)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note" style={{ padding: "0 18px 14px" }}>Total seluruh tim sepanjang tahun: {formatHours(rows.reduce((s, r) => s + r.total, 0))}.</p>
    </section>
  );
}
