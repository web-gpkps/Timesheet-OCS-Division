"use client";

import { useEffect, useRef, useState } from "react";
import type { Routine } from "@/domain/jadwal";
import type { ActivityOption } from "./ActivitySelect";
import { AgendaPanel, type AgendaItem, type RoutineHistoryItem } from "./AgendaPanel";
import { DayWatch } from "./DayWatch";
import { EntriesTable } from "./EntriesTable";
import type { EntryRow } from "./EntryDialogs";
import { MobileCollapse } from "./MobileCollapse";
import { ScopeToggle, type Scope } from "./ScopeToggle";
import { Ribbon, type RibbonLane } from "./Ribbon";
import { TimerPanel, type RunningInfo } from "./TimerPanel";
import { waitingTodos, type TodoItem } from "./TodoPanel";

/** The working surface of "Hari ini": clock, day ribbon, plan, and the day's entries. */
export function TodayBoard({
  runnings,
  multi,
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
  /** Semua pekerjaan berjalan milik sendiri (akun multi task bisa lebih dari satu), yang paling baru di akhir. */
  runnings: readonly RunningInfo[];
  /** Akun ini boleh menjalankan beberapa pekerjaan sekaligus. */
  multi: boolean;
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
  const shown = scope === "mine" ? entries.filter((e) => e.name === viewerName) : entries;
  const [requestEdit, setRequestEdit] = useState<{ id: string; nonce: number } | null>(null);
  const [finishRequest, setFinishRequest] = useState<{ nonce: number } | null>(null);
  // Pekerjaan yang tampil di panel atas: yang dipilih lewat klik kartu, bawaannya yang paling baru dimulai.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = runnings.find((r) => r.id === selectedId) ?? runnings[runnings.length - 1] ?? null;
  // Pekerjaan yang baru dimulai langsung menjadi yang tampil di panel atas.
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(runnings.map((r) => r.id));
    const fresh = seen.current ? runnings.filter((r) => !seen.current!.has(r.id)) : [];
    seen.current = ids;
    if (fresh.length > 0) setSelectedId(fresh[fresh.length - 1]!.id);
  }, [runnings]);
  // Satu pekerjaan berjalan menahan Mulai kecuali akun multi task.
  const busy = runnings.length > 0 && !multi;

  const timer = (
    <TimerPanel
      running={selected}
      runnings={runnings}
      multi={multi}
      onSelect={multi ? setSelectedId : undefined}
      activities={activities}
      serverEpoch={serverEpoch}
      today={today}
      todos={todos}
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
      <Ribbon lanes={lanes} serverEpoch={serverEpoch} isToday viewerName={viewerName} />
    </MobileCollapse>
  );

  return (
    <div className="stack">
      <DayWatch serverEpoch={serverEpoch} today={today} />
      {/* Di HP garis waktu disembunyikan dulu (tombol Lihat); di layar lebar selalu tampil. */}
      {(multi && runnings.length > 0) || waitingTodos(todos).length > 0 ? (
        <>
          {/* Akun multi task yang sedang bekerja, atau akun mana pun yang sudah punya rencana: panel hijau mendatar (Sedang dikerjakan / Mulai di kiri, rencana di kanan); garis waktu di kiri bawahnya, Ringkasan Anda di kanannya. */}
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

      <AgendaPanel agenda={agenda} routines={routines} routineHistory={routineHistory} today={today} busy={busy} scope={scope} onScopeChange={setScope} canAdd={canAddAgenda} activities={activities} people={people} meName={viewerName} />

      <section className="panel" aria-label="Pekerjaan hari ini">
        <header>
          <h2>Pekerjaan hari ini</h2>
          <span className="head-tools">
            {showPerson && <ScopeToggle scope={scope} onChange={setScope} label="Cakupan pekerjaan hari ini" />}
            <span className="note">{shown.length} entri</span>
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
            onFinish={(id) => { setSelectedId(id); setFinishRequest({ nonce: Date.now() }); }}
            allowContinue
            busy={busy}
            selectedId={selected?.id ?? null}
            onSelectRunning={multi ? setSelectedId : undefined}
          />
        </div>
      </section>
    </div>
  );
}
