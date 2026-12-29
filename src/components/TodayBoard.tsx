"use client";

import { useEffect, useRef, useState } from "react";
import type { Routine } from "@/domain/jadwal";
import type { ActivityOption } from "./ActivitySelect";
import { AgendaPanel, type AgendaItem, type RoutineHistoryItem } from "./AgendaPanel";
import { DayWatch } from "./DayWatch";
import { EntriesTable } from "./EntriesTable";
import type { EntryRow } from "./EntryDialogs";
import { MobileCollapse } from "./MobileCollapse";
import { LeaveDialog } from "./LeaveDialog";
import { ScopeToggle, type Scope } from "./ScopeToggle";
import { Ribbon, type RibbonLane } from "./Ribbon";
import { TimerPanel, type RunningInfo } from "./TimerPanel";
import { waitingTodos, type TodoItem } from "./TodoPanel";

type Urutan = "selesai" | "jam";

/**
 * Urutan baris "Pekerjaan hari ini". "selesai": yang sedang berjalan selalu paling atas (terbaru dimulai di atas), lalu yang
 * paling baru selesai. "jam": urutan jam mulai bawaan. Urutan stabil: baris yang setara tetap pada urutan asalnya.
 */
function urutkan<T extends { running: boolean; startSecs: number | null; endSecs: number | null }>(rows: readonly T[], by: Urutan): T[] {
  if (by === "jam") return [...rows];
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      if (a.row.running !== b.row.running) return a.row.running ? -1 : 1;
      const key = (r: T) => (r.running ? (r.startSecs ?? -1) : (r.endSecs ?? -1));
      return key(b.row) - key(a.row) || (b.row.startSecs ?? -1) - (a.row.startSecs ?? -1) || a.index - b.index;
    })
    .map((x) => x.row);
}

/** The working surface of "Hari ini": clock, day ribbon, plan, and the day's entries. */
export function TodayBoard({
  pauseNoteOptional,
  runnings,
  activities,
  todos,
  agenda,
  routines,
  routineHistory,
  lanes,
  entries,
  summary,
  today,
  serverEpoch,
  viewerName,
  canEditAll,
  editableNames,
  showPerson,
  canSeeTeam,
  canAddAgenda,
  people,
}: {
  pauseNoteOptional: boolean;
  /** Semua pekerjaan berjalan milik sendiri, yang paling baru di akhir. */
  runnings: readonly RunningInfo[];
  activities: readonly ActivityOption[];
  todos: readonly TodoItem[];
  agenda: readonly AgendaItem[];
  routines: readonly Routine[];
  routineHistory: readonly RoutineHistoryItem[];
  lanes: readonly RibbonLane[];
  entries: readonly EntryRow[];
  summary: React.ReactNode;
  today: string;
  serverEpoch: number;
  viewerName: string;
  canEditAll: boolean;
  editableNames: readonly string[];
  showPerson: boolean;
  /** Manajer (Division Head, Admin Analyst): bawaan "Milik saya" supaya daftar tidak ramai; yang lain tetap melihat seperti biasa. */
  canSeeTeam: boolean;
  /** Hanya Admin: boleh menambah agenda. */
  canAddAgenda: boolean;
  /** Nama anggota tim aktif (pilihan penanggung jawab agenda baru). */
  people: readonly string[];
}) {
  const [scope, setScope] = useState<Scope>(canSeeTeam ? "mine" : "all");
  const [urutan, setUrutan] = useState<Urutan>("selesai");
  const [createNonce, setCreateNonce] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const scoped = scope === "mine" ? entries.filter((e) => e.name === viewerName) : entries;
  const shown = urutkan(scoped, urutan);
  const [requestEdit, setRequestEdit] = useState<{ id: string; nonce: number } | null>(null);
  const [finishRequest, setFinishRequest] = useState<{ nonce: number } | null>(null);
  // Pekerjaan yang tampil di panel atas: yang dipilih lewat klik kartu, bawaannya yang paling baru dimulai.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const linkedRunningIds = new Set(todos.map((todo) => todo.entryId));
  const visibleTodos: TodoItem[] = [
    ...todos,
    ...runnings.filter((running) => !linkedRunningIds.has(running.id)).map((running) => ({
      id: `running:${running.id}`,
      date: running.date,
      activity: running.activity,
      description: running.description,
      status: "Berjalan" as const,
      entryId: running.id,
    })),
  ];
  const selected = runnings.find((r) => r.id === selectedId) ?? runnings[runnings.length - 1] ?? null;
  const requestFinish = (id: string) => {
    setSelectedId(id);
    setFinishRequest({ nonce: Date.now() });
  };
  // Pekerjaan yang baru dimulai langsung menjadi yang tampil di panel atas.
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(runnings.map((r) => r.id));
    const fresh = seen.current ? runnings.filter((r) => !seen.current!.has(r.id)) : [];
    seen.current = ids;
    if (fresh.length > 0) setSelectedId(fresh[fresh.length - 1]!.id);
  }, [runnings]);

  const timer = (
    <TimerPanel
      pauseNoteOptional={pauseNoteOptional}
      running={selected}
      runnings={runnings}
      onSelect={setSelectedId}
      activities={activities}
      serverEpoch={serverEpoch}
      today={today}
      todos={visibleTodos}
      onCorrect={(id) => setRequestEdit({ id, nonce: Date.now() })}
      finishRequest={finishRequest}
    />
  );
  const timeline = (
    <MobileCollapse
      title="Garis waktu hari ini"
      note={showPerson ? "Seluruh tim yang bisa Anda lihat" : "Pekerjaan Anda"}
      label="Garis waktu"
      id="tl-body"
    >
      <Ribbon lanes={lanes} serverEpoch={serverEpoch} isToday date={today} viewerName={viewerName} />
    </MobileCollapse>
  );

  return (
    <div className="stack">
      <DayWatch serverEpoch={serverEpoch} today={today} />
      {/* Di HP garis waktu disembunyikan dulu (tombol Lihat); di layar lebar selalu tampil. */}
      {runnings.length > 0 || waitingTodos(todos).length > 0 ? (
        <>
          {timer}
          <div className="cols even eq">
            {timeline}
            {summary}
          </div>
        </>
      ) : (
        <div className="cols today-cols">
          {timer}
          <div className="stack">
            {timeline}
            {summary}
          </div>
        </div>
      )}

      <AgendaPanel agenda={agenda} routines={routines} routineHistory={routineHistory} today={today} scope={scope} onScopeChange={setScope} canAdd={canAddAgenda} activities={activities} people={people} meName={viewerName} runnings={runnings} onSelectRunning={setSelectedId} onFinish={requestFinish} />

      <section className="panel" aria-label="Pekerjaan hari ini">
        <header>
          <h2>Pekerjaan hari ini</h2>
          <span className="head-tools">
            <div className="seg-pick quiet" role="group" aria-label="Urutan pekerjaan hari ini">
              <button type="button" className={`btn small${urutan === "selesai" ? " go" : ""}`} aria-pressed={urutan === "selesai"} onClick={() => setUrutan("selesai")}>
                Terbaru selesai
              </button>
              <button type="button" className={`btn small${urutan === "jam" ? " go" : ""}`} aria-pressed={urutan === "jam"} onClick={() => setUrutan("jam")}>
                Jam mulai
              </button>
            </div>
            {showPerson && <ScopeToggle scope={scope} onChange={setScope} label="Cakupan pekerjaan hari ini" />}
            <span className="note">{shown.length} entri</span>
            <button type="button" className="btn small no-print no-present" onClick={() => setLeaving(true)}>
              Tidak masuk
            </button>
            <button type="button" className="btn small soft-red no-print no-present" onClick={() => setCreateNonce((n) => n + 1)}>
              Isi pekerjaan terlewat
            </button>
          </span>
        </header>
        <div style={{ paddingTop: 10 }}>
          <EntriesTable
            entries={shown}
            activities={activities}
            today={today}
            viewerName={viewerName}
            canEditAll={canEditAll}
            editableNames={editableNames}
            showPerson={showPerson && scope === "all"}
            showDate={false}
            dimDone
            emptyTitle="Belum ada pekerjaan tercatat hari ini."
            emptyHint={scope === "mine" && entries.length > 0 ? "Pilih Seluruh tim untuk melihat pekerjaan anggota lain." : "Tekan Mulai pada panel jam, atau mulai dari rencana kerja."}
            requestEdit={requestEdit}
            allowCreate={false}
            createRequest={createNonce}
            onFinish={requestFinish}
            allowContinue
            reasonOptional={pauseNoteOptional}
            selectedId={selected?.id ?? null}
            onSelectRunning={setSelectedId}
          />
        </div>
      </section>
      <LeaveDialog open={leaving} onClose={() => setLeaving(false)} today={today} />
    </div>
  );
}
