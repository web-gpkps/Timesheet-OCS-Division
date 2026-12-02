import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { PrintButton } from "@/components/PrintButton";
import { readEntries, toViews } from "@/data/entries";
import { readMaster } from "@/data/master";
import { dailyGrid, holidaySet, monthReport, yearGrid } from "@/domain/report";
import { requireManager } from "@/lib/auth";
import {
  DAYS_SHORT_ID,
  MONTHS_SHORT_ID,
  formatHours,
  jakartaNow,
  monthName,
  monthOf,
} from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rekap dan laporan" };

type Search = Promise<{ tab?: string; bulan?: string; tahun?: string }>;
const TABS = [
  { key: "laporan", label: "Laporan Direksi" },
  { key: "harian", label: "Kelengkapan harian" },
  { key: "tahunan", label: "Rekap tahunan" },
] as const;

const h = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("id-ID");
const pct = (n: number | null): string => (n === null ? "—" : `${Math.round(n * 1000) / 10}%`);

export default async function ReportPage({ searchParams }: { searchParams: Search }) {
  const user = await requireManager();
  const query = await searchParams;
  const now = jakartaNow();
  const tab = TABS.find((t) => t.key === query.tab)?.key ?? "laporan";
  const month = /^\d{4}-\d{2}$/.test(query.bulan ?? "") ? query.bulan! : monthOf(now.date);
  const year = /^\d{4}$/.test(query.tahun ?? "") ? Number(query.tahun) : Number(month.slice(0, 4));

  const [master, entries] = await Promise.all([readMaster(), readEntries()]);
  const views = toViews(entries, master.people, master.activities);
  const holidays = holidaySet(master.holidays);
  const staff = master.people.filter((p) => p.active);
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
          <Link key={t.key} href={`/rekap?tab=${t.key}&bulan=${month}`} aria-current={tab === t.key ? "page" : undefined}>
            {t.label}
          </Link>
        ))}
      </nav>

      <form className="filters no-print" method="get">
        <input type="hidden" name="tab" value={tab} />
        {tab === "tahunan" ? (
          <div className="field">
            <label><span>Tahun</span><input type="number" name="tahun" defaultValue={year} min={2020} max={2100} /></label>
          </div>
        ) : (
          <div className="field">
            <label><span>Bulan</span><input type="month" name="bulan" defaultValue={month} /></label>
          </div>
        )}
        <button className="btn">Tampilkan</button>
      </form>

      {tab === "laporan" && <MonthlyReport month={month} title={`${monthName(m! - 1)} ${y}`} views={views} staff={staff} holidays={holidays} abk={master.abk} groups={master.groups} />}
      {tab === "harian" && <DailyCompleteness month={month} title={`${monthName(m! - 1)} ${y}`} views={views} staff={staff} master={master} today={now.date} />}
      {tab === "tahunan" && <YearTable year={year} views={views} staff={staff} />}
    </AppShell>
  );
}

type Views = ReturnType<typeof toViews>;
type Staff = Awaited<ReturnType<typeof readMaster>>["people"];

function MonthlyReport({
  month, title, views, staff, holidays, abk, groups,
}: {
  month: string; title: string; views: Views; staff: Staff; holidays: Set<string>;
  abk: Record<string, number>; groups: string[];
}) {
  const r = monthReport(views, staff, holidays, abk, groups, month);
  return (
    <div className="stack">
      <div>
        <h2 className="sign" style={{ fontSize: 28 }}>Laporan kinerja unit OCS, {title}</h2>
        <p className="note">Customer Service Division (OCS), Direktorat Operasi, PT Gapura Angkasa. Hari kerja bulan ini: {r.workdays} hari.</p>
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
        <div className="scroll">
          <table className="t">
            <thead>
              <tr><th>Nama</th><th className="num">Jam tercatat</th><th className="num">Jam efektif bulan</th><th className="num">Utilisasi</th><th className="num">Jam rencana kerja</th><th className="num">Jam di luar rencana</th><th className="num">Output selesai</th></tr>
            </thead>
            <tbody>
              {[...r.people, r.total].map((p, i, all) => (
                <tr key={p.name} style={i === all.length - 1 ? { fontWeight: 700 } : undefined}>
                  <td>{p.name}</td>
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
        <div className="scroll">
          <table className="t">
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

function DailyCompleteness({
  month, title, views, staff, master, today,
}: {
  month: string; title: string; views: Views; staff: Staff;
  master: Awaited<ReturnType<typeof readMaster>>; today: string;
}) {
  const { days, totals } = dailyGrid(views, staff, master.holidays, month, today);
  const missingCount = days.reduce((s, d) => s + d.missing.length, 0);
  return (
    <section className="panel">
      <header>
        <h2>Kelengkapan pengisian, {title}</h2>
        <span className="note">
          {missingCount === 0 ? "Semua hari kerja terisi." : `${missingCount} hari kerja belum terisi (merah).`} Kuning: kurang dari jam efektif harian.
        </span>
      </header>
      <div className="scroll">
        <table className="t grid">
          <thead>
            <tr><th className="date">Tanggal</th>{staff.map((p) => <th key={p.name}>{p.name.split(" ")[0]}</th>)}</tr>
          </thead>
          <tbody>
            {days.map((d) => {
              const day = Number(d.date.slice(8));
              return (
                <tr key={d.date}>
                  <td className="date" title={d.holiday ?? undefined}>
                    {DAYS_SHORT_ID[d.weekday]}, {day} {MONTHS_SHORT_ID[Number(d.date.slice(5, 7)) - 1]}
                    {d.holiday && <span className="sub"> libur</span>}
                  </td>
                  {staff.map((p) => {
                    const cls = !d.isWorkday ? "off" : d.missing.includes(p.name) ? "miss" : d.short.includes(p.name) ? "short" : "";
                    return <td key={p.name} className={cls}>{!d.isWorkday && !d.hours[p.name] ? "" : d.hours[p.name] ? h(d.hours[p.name]!) : d.missing.includes(p.name) ? "kosong" : "0"}</td>;
                  })}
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
  return (
    <section className="panel">
      <header><h2>Jam kerja per bulan, {year}</h2><span className="note">Rata-rata dihitung dari bulan yang berisi data.</span></header>
      <div className="scroll">
        <table className="t grid">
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
                <td className="date">{r.name}</td>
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
