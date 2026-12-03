import { AppShell } from "@/components/AppShell";
import { HistoryBoard } from "@/components/HistoryBoard";
import { readEntries, toViews } from "@/data/entries";
import { readMaster } from "@/data/master";
import { isAdmin, isManager, visiblePeople } from "@/domain/access";
import { ENTRY_STATUSES } from "@/domain/types";
import { toEntryRow } from "@/domain/to-row";
import { requireUser } from "@/lib/auth";
import { safeFileName } from "@/lib/names";
import { formatHours, jakartaNow, monthOf } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Riwayat" };

type Search = Promise<{ bulan?: string; nama?: string; status?: string }>;

export default async function HistoryPage({ searchParams }: { searchParams: Search }) {
  // Auth dan pembacaan data berjalan bersamaan; redirect requireUser tetap berlaku sebelum apa pun dirender.
  const [user, query, master, entries] = await Promise.all([requireUser(), searchParams, readMaster(), readEntries()]);
  const now = jakartaNow();
  const month = /^\d{4}-\d{2}$/.test(query.bulan ?? "") ? query.bulan! : monthOf(now.date);
  const people = visiblePeople(user, master.people);
  const names = new Set(people.map((p) => p.name));
  const person = query.nama && names.has(query.nama) ? query.nama : "";
  const status = (ENTRY_STATUSES as readonly string[]).includes(query.status ?? "") ? query.status! : "";

  const rows = toViews(entries, master.people, master.activities)
    .filter((e) => names.has(e.name) && monthOf(e.date) === month)
    .filter((e) => !person || e.name === person)
    .filter((e) => !status || e.status === status)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.startSecs ?? 0) - (a.startSecs ?? 0));

  const hours = rows
    .filter((e) => e.hours !== null && e.kind !== "Tidak bekerja")
    .reduce((s, e) => s + e.hours!, 0);

  return (
    <AppShell user={user} active="history">
      <div className="page-head">
        <div>
          <h1>Riwayat</h1>
          <p>
            {isManager(user.role)
              ? isAdmin(user.role)
                ? "Seluruh pekerjaan tim."
                : "Seluruh pekerjaan tim. Anda bisa mengubah pekerjaan Anda sendiri."
              : "Pekerjaan Anda dan sesama Analyst. Anda hanya bisa mengubah milik sendiri."}
          </p>
        </div>
      </div>

      <form className="filters no-print" method="get">
        <div className="field">
          <label>
            <span>Bulan</span>
            <input type="month" name="bulan" defaultValue={month} />
          </label>
        </div>
        <div className="field">
          <label>
            <span>Nama</span>
            <select name="nama" defaultValue={person}>
              <option value="">Semua</option>
              {people.map((p) => <option key={p.name}>{p.name}</option>)}
            </select>
          </label>
        </div>
        <div className="field">
          <label>
            <span>Status</span>
            <select name="status" defaultValue={status}>
              <option value="">Semua</option>
              {ENTRY_STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
        </div>
        <button className="btn">Terapkan</button>
      </form>

      <div className="kpis" style={{ marginBottom: 20 }}>
        <div className="kpi"><div className="n">{formatHours(hours)}</div><div className="l">jam kerja tercatat</div></div>
        <div className="kpi"><div className="n">{rows.length}</div><div className="l">pekerjaan</div></div>
        <div className="kpi"><div className="n">{rows.filter((e) => e.status === "Selesai").length}</div><div className="l">selesai</div></div>
        <div className={`kpi${rows.some((e) => e.status === "Tertunda") ? " warn" : ""}`}>
          <div className="n">{rows.filter((e) => e.status === "Tertunda").length}</div>
          <div className="l">tertunda</div>
        </div>
      </div>

      <HistoryBoard
        entries={rows.map(toEntryRow)}
        activities={master.activities.map((a) => ({ name: a.name, group: a.group, code: a.code }))}
        today={now.date}
        viewerName={user.name}
        canEditAll={isAdmin(user.role)}
        editableNames={master.people.filter((p) => p.active && p.role).map((p) => p.name)}
        filename={`timesheet-ocs-${month}${person ? `-${safeFileName(person)}` : ""}.csv`}
      />
    </AppShell>
  );
}
