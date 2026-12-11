import { AppShell } from "@/components/AppShell";
import { MobileCollapse } from "@/components/MobileCollapse";
import { RingkasanPeriode, type DaySummary } from "@/components/RingkasanPeriode";
import { TodayBoard } from "@/components/TodayBoard";
import { readEntriesAll, toViews } from "@/data/entries";
import { readAgenda } from "@/data/jadwal";
import { readMaster } from "@/data/master";
import { readRutinDone } from "@/data/rutin";
import { readTodosAll } from "@/data/todos";
import { continuations } from "@/domain/continuation";
import { isTestName, testPerson } from "@/domain/test-account";
import { canMultiTask, isAdmin, isManagerUser, visiblePeople } from "@/domain/access";
import { isOpen, monthlySeriesIds, ownedBy, routinePeriod, routinesFor } from "@/domain/jadwal";
import { toEntryRow } from "@/domain/to-row";
import type { EntryView } from "@/domain/types";
import { requireUser } from "@/lib/auth";
import { formatClock, formatDateLong, formatHours, jakartaNow } from "@/lib/time";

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
  const [user, master, entriesAll, todosAll, agendaAll, rutinDone] = await Promise.all([
    requireUser(),
    readMaster(),
    readEntriesAll(),
    readTodosAll(),
    readAgenda(),
    readRutinDone(),
  ]);
  const now = jakartaNow();
  const today = now.date;

  // Data akun uji hanya untuk akun uji itu sendiri; bagi yang lain disaring di sini dan tidak pernah sampai ke tampilan.
  const entries = user.test ? entriesAll : entriesAll.filter((e) => !isTestName(e.name));
  const todos = user.test ? todosAll : todosAll.filter((t) => !isTestName(t.name));
  const roster = user.test && master.testAccount ? [...master.people, testPerson(master.testAccount)] : master.people;
  const people = visiblePeople(user, roster);
  const names = new Set(people.map((p) => p.name));
  const views = toViews(entries, roster, master.activities);
  const todayViews = views.filter((e) => e.date === today && names.has(e.name));

  // A task left running from an earlier day still blocks Mulai, so look at all of mine.
  // Akun multi task bisa punya beberapa pekerjaan berjalan; yang lain paling banyak satu.
  const multi = canMultiTask(user.name);
  const runningAll = views
    .filter((e) => e.name === user.name && e.running && e.startSecs !== null)
    .sort((a, b) => (a.date === b.date ? a.startSecs! - b.startSecs! : a.date < b.date ? -1 : 1));
  const running = runningAll[runningAll.length - 1] ?? null;
  const visibleToday = [...todayViews];
  for (const r of runningAll) if (r.date !== today) visibleToday.push(r);
  visibleToday.sort(byStart);

  // Pekerjaan Tertunda yang sudah diteruskan tidak ditampilkan lagi sebagai baris sendiri: lanjutannya (berjalan atau selesai)
  // membawa riwayatnya, jadi satu pekerjaan satu baris. Jam keduanya tetap terhitung di laporan.
  // Hubungan lanjutan memakai id sesi sebelumnya (tetap terbaca walau uraian diubah saat mengakhiri), lihat `domain/continuation`.
  const continued = continuations(views); // id sesi lama -> id lanjutannya
  const continuedNotes = new Map<string, string[]>();
  const hiddenIds = new Set<string>();
  const byId = new Map(visibleToday.map((e) => [e.id, e]));
  const order = [...visibleToday].sort((a, b) => (a.startSecs ?? 0) - (b.startSecs ?? 0));
  for (const t of order) {
    const nextId = continued.get(t.id);
    if (!nextId || !byId.has(nextId) || t.startSecs === null || t.endSecs === null) continue;
    hiddenIds.add(t.id);
    const label = `${t.status === "Selesai" ? "selesai " : ""}${formatClock(t.startSecs)}–${formatClock(t.endSecs)}${t.hours !== null ? `, ${formatHours(t.realHours ?? t.hours)}` : ""}`;
    // Sesi yang sendiri hasil lanjutan membawa catatannya ke lanjutan berikutnya (A, A', A'' tetap satu baris).
    continuedNotes.set(nextId, [...(continuedNotes.get(t.id) ?? []), label, ...(continuedNotes.get(nextId) ?? [])]);
  }
  const todayRows = visibleToday
    .filter((e) => !hiddenIds.has(e.id))
    .map((e) => {
      const notes = continuedNotes.get(e.id);
      return notes ? { ...toEntryRow(e), continuedNote: `Dilanjutkan dari sesi sebelumnya (${notes.join("; ")})` } : toEntryRow(e);
    });

  const me = master.people.find((p) => p.name === user.name);
  const target = me?.hoursPerDay ?? 6;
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

  // Rencana yang terkait pekerjaan (Berjalan/Selesai) selalu menampilkan judul dan keterangan pekerjaannya yang terbaru,
  // jadi hasil Edit/Koreksi langsung terlihat di kartu walau baris rencana di Database belum ikut diperbarui.
  const entryById = new Map(views.map((e) => [e.id, e]));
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
    .map((t) => {
      const linked = (t.status === "Berjalan" || t.status === "Selesai") && t.entryId ? entryById.get(t.entryId) : undefined;
      return { ...t, activity: linked?.activity ?? t.activity, description: linked?.description ?? t.description };
    })
    .map((t) => ({
      id: t.id,
      date: t.date,
      activity: t.activity,
      description: t.description,
      status: t.status,
      // Pekerjaan yang sedang berjalan untuk rencana ini (kartu yang diklik memilih pekerjaan di panel atas).
      entryId: t.status === "Berjalan" ? t.entryId : undefined,
      // Rencana yang pekerjaannya pernah diputuskan Tertunda ditandai menonjol sampai diselesaikan.
      // Begitu rencananya dilanjutkan (status Berjalan), tanda Tertunda hilang dan cukup tampil Berjalan.
      tertunda: t.status !== "Berjalan" && views.some(
        (e) => e.name === user.name && e.status === "Tertunda" && e.activity === t.activity && e.description === t.description,
      ),
    }));

  // Agenda bertanggal yang masih terbuka sampai ujung jadwal (panel mengelompokkan per bulan). Analyst hanya melihat miliknya.
  const meRef = { name: user.name, jabatan: me?.jabatan ?? user.jabatan };
  // Yang Selesai ikut dikirim tanpa batas hari (menu Selesai): pengaman bila salah pencet; hanya Admin yang bisa mengembalikan.
  // Rangkaian bulanan dikenali dari seluruh jadwal (bukan hanya milik saya) supaya hasilnya sama untuk semua orang.
  const series = monthlySeriesIds(agendaAll);
  const agenda = agendaAll
    .filter((a) => isOpen(a) || a.status === "Selesai")
    .map((a) => ({ a, mine: ownedBy(a, meRef) }))
    .filter(({ mine }) => mine || isManagerUser(user))
    .map(({ a, mine }) => ({
      id: a.id,
      start: a.start,
      due: a.due,
      title: a.title,
      bab: a.bab,
      sub: a.sub,
      output: a.output,
      status: a.status,
      doneDate: a.doneDate,
      note: a.note,
      series: series.has(a.id),
      mine,
      canAct: isAdmin(user.role) || mine,
      canRestore: isAdmin(user.role),
    }));
  // Centang rutin milik sendiri: Harian per tanggal, Mingguan per pekan. Periode lain berarti belum dicentang lagi.
  const myDone = new Set(rutinDone.filter((r) => r.name === user.name).map((r) => `${r.code}|${r.period}`));
  const routines = routinesFor(meRef, master.activities).map((r) => ({
    ...r,
    done: myDone.has(`${r.code}|${routinePeriod(r.frequency, today)}`),
  }));
  // Riwayat centang untuk menu Selesai (terbaru dulu, dibatasi).
  const routineHistory = rutinDone
    .filter((r) => r.name === user.name)
    .sort((a, b) => b.doneAt.localeCompare(a.doneAt))
    .slice(0, 40)
    .map((r) => ({
      id: r.id,
      title: master.activities.find((a) => a.code === r.code)?.name ?? r.code,
      frequency: r.frequency,
      period: r.period,
      doneAt: r.doneAt,
    }));

  // Rekap per hari milik sendiri, supaya Ringkasan Anda bisa dialihkan ke harian, mingguan, bulanan, tahunan atau tanggal lain.
  const byDay = new Map<string, DaySummary>();
  for (const e of views) {
    if (e.name !== user.name || !e.date) continue;
    const d = byDay.get(e.date) ?? { date: e.date, hours: 0, jobs: 0, done: 0, tertunda: 0 };
    if (e.hours !== null && e.kind !== "Tidak bekerja") d.hours += e.hours;
    // Sesi yang sudah digantikan lanjutannya tidak dihitung lagi sebagai pekerjaan sendiri (jamnya tetap masuk di atas).
    if (continued.has(e.id)) {
      byDay.set(e.date, d);
      continue;
    }
    d.jobs += 1;
    if (e.status === "Selesai") d.done += 1;
    if (e.status === "Tertunda") d.tertunda += 1;
    byDay.set(e.date, d);
  }

  const summary = (
    <MobileCollapse key="summary" title="Ringkasan Anda" note={`Acuan ${target} jam kerja efektif`} label="Ringkasan Anda" id="ringkasan-body">
      <RingkasanPeriode
        days={[...byDay.values()]}
        holidays={master.holidays.map((h) => h.date)}
        hoursPerDay={target}
        today={today}
        late={late}
        running={running !== null}
      />
    </MobileCollapse>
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
        runnings={runningAll.map((r) => ({
          id: r.id,
          activity: r.activity,
          description: r.description,
          date: r.date,
          startSecs: r.startSecs!,
          startedAt: r.startedAt,
          progress: r.progress,
        }))}
        multi={multi}
        activities={master.activities.map((a) => ({ name: a.name, group: a.group, code: a.code }))}
        todos={myTodos}
        agenda={agenda}
        routines={routines}
        routineHistory={routineHistory}
        lanes={lanes}
        entries={todayRows}
        summary={summary}
        today={today}
        serverEpoch={now.epoch}
        viewerName={user.name}
        canEditAll={isAdmin(user.role)}
        editableNames={master.people.filter((p) => p.active && p.role).map((p) => p.name)}
        showPerson={people.length > 1}
        canSeeTeam={isManagerUser(user) && !user.test /* akun uji: bawaan Seluruh tim (tanpa penugasan sendiri), hanya lihat */}
        canAddAgenda={isAdmin(user.role)}
        people={master.people.filter((p) => p.active).map((p) => p.name)}
      />
    </AppShell>
  );
}
