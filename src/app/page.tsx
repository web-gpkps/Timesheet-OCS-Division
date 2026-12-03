import { AppShell } from "@/components/AppShell";
import { TodayBoard } from "@/components/TodayBoard";
import { readEntries, toViews } from "@/data/entries";
import { readMaster } from "@/data/master";
import { readTodos } from "@/data/todos";
import { isAdmin, visiblePeople } from "@/domain/access";
import { toEntryRow } from "@/domain/to-row";
import type { EntryView } from "@/domain/types";
import { requireUser } from "@/lib/auth";
import { formatDateLong, formatHours, jakartaNow } from "@/lib/time";

export const dynamic = "force-dynamic";
// `template` di layout tidak berlaku untuk halaman di segmen yang sama dengan layout itu.
export const metadata = { title: { absolute: "Hari ini · Timesheet OCS" } };

/** Pekerjaan berjalan di atas, lalu menurut jam mulai; entri tanpa jam mulai di akhir. */
function byStart(a: EntryView, b: EntryView): number {
  if (a.running !== b.running) return a.running ? -1 : 1;
  if (a.startSecs === b.startSecs) return 0;
  if (a.startSecs === null) return 1;
  if (b.startSecs === null) return -1;
  return a.startSecs - b.startSecs;
}

export default async function TodayPage() {
  const [user, master, entries, todos] = await Promise.all([
    requireUser(),
    readMaster(),
    readEntries(),
    readTodos(),
  ]);
  const now = jakartaNow();
  const today = now.date;

  const people = visiblePeople(user, master.people);
  const names = new Set(people.map((p) => p.name));
  const views = toViews(entries, master.people, master.activities);
  const todayViews = views.filter((e) => e.date === today && names.has(e.name));

  // A task left running from an earlier day still blocks Mulai, so look at all of mine.
  const running = views.find((e) => e.name === user.name && e.running) ?? null;
  const visibleToday = [...todayViews];
  if (running && running.date !== today) visibleToday.push(running);
  visibleToday.sort(byStart);

  const me = master.people.find((p) => p.name === user.name);
  const target = me?.hoursPerDay ?? 6;
  const doneHours = todayViews
    .filter((e) => e.name === user.name && e.hours !== null && e.kind !== "Tidak bekerja")
    .reduce((s, e) => s + e.hours!, 0);
  const myToday = todayViews.filter((e) => e.name === user.name);
  const pct = Math.min(100, Math.round((doneHours / target) * 100));
  const late = now.secs >= 17 * 3600;

  const lanes = [...people]
    .sort((a, b) => (a.name === user.name ? -1 : b.name === user.name ? 1 : 0))
    .map((p) => ({
      name: p.name,
      jabatan: p.jabatan,
      segments: todayViews
        .filter((e) => e.name === p.name && e.startSecs !== null)
        .map((e) => ({
          id: e.id,
          activity: e.activity,
          description: e.description,
          startSecs: e.startSecs!,
          endSecs: e.endSecs,
          kind: e.kind,
          running: e.running,
        })),
    }));

  const myTodos = todos
    .filter(
      (t) =>
        t.name === user.name &&
        t.status !== "Batal" &&
        (t.date === today ||
          (t.date < today && (t.status === "Belum" || t.status === "Berjalan")) ||
          // Rencana bertanggal nanti tampil di "Rencana mendatang" supaya bisa dilihat dan dibatalkan.
          (t.date > today && t.status === "Belum")),
    )
    .map((t) => ({ id: t.id, date: t.date, activity: t.activity, description: t.description, status: t.status }));

  const summary = (
    <section key="summary" className="panel" aria-label="Ringkasan hari ini">
      <header>
        <h2>Ringkasan Anda</h2>
        <span className="note">Acuan {target} jam kerja efektif</span>
      </header>
      <div className="body">
        <div className="row" style={{ alignItems: "baseline", gap: 10 }}>
          <span className="big-n">{formatHours(doneHours)}</span>
          <span className="note">tercatat selesai hari ini</span>
        </div>
        <div className="gauge" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Jam tercatat dibanding acuan harian">
          <i style={{ width: `${pct}%` }} />
        </div>
        <p className="note">
          {myToday.length} pekerjaan, {myToday.filter((e) => e.status === "Selesai").length} selesai
          {myToday.some((e) => e.status === "Tertunda") ? `, ${myToday.filter((e) => e.status === "Tertunda").length} tertunda` : ""}.
        </p>
        {late && myToday.length === 0 && (
          <p className="banner warn" style={{ marginTop: 14 }}>
            Sudah lewat pukul 17.00 dan belum ada pekerjaan tercatat. Isi lewat “Isi pekerjaan terlewat”
            pada daftar di bawah.
          </p>
        )}
        {late && myToday.length > 0 && !running && (
          <p className="banner ok" style={{ marginTop: 14 }}>Pekerjaan hari ini sudah tercatat.</p>
        )}
      </div>
    </section>
  );

  return (
    <AppShell user={user} active="today">
      <div className="page-head">
        <div>
          <h1>Hari ini</h1>
          <p>{formatDateLong(today)}. Selamat bekerja, {user.name.split(" ")[0]}.</p>
        </div>
      </div>
      <TodayBoard
        running={
          running && running.startSecs !== null
            ? {
                id: running.id,
                activity: running.activity,
                description: running.description,
                date: running.date,
                startSecs: running.startSecs,
                startedAt: running.startedAt,
              }
            : null
        }
        activities={master.activities.map((a) => ({ name: a.name, group: a.group, code: a.code }))}
        todos={myTodos}
        lanes={lanes}
        entries={visibleToday.map(toEntryRow)}
        summary={summary}
        today={today}
        serverEpoch={now.epoch}
        viewerName={user.name}
        canEditAll={isAdmin(user.role)}
        editableNames={master.people.filter((p) => p.active && p.role).map((p) => p.name)}
        showPerson={people.length > 1}
      />
    </AppShell>
  );
}
