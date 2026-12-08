"use client";

import { useState } from "react";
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
import type { TodoItem } from "./TodoPanel";

/** The working surface of "Hari ini": clock, day ribbon, plan, and the day's entries. */
export function TodayBoard({
  running,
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
}: {
  running: RunningInfo | null;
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
}) {
  const [scope, setScope] = useState<Scope>(canSeeTeam ? "mine" : "all");
  const shown = scope === "mine" ? entries.filter((e) => e.name === viewerName) : entries;
  const [requestEdit, setRequestEdit] = useState<{ id: string; nonce: number } | null>(null);
  const [finishRequest, setFinishRequest] = useState<{ nonce: number } | null>(null);

  return (
    <div className="stack">
      <DayWatch serverEpoch={serverEpoch} today={today} />
      <div className="cols today-cols">
        <TimerPanel
          running={running}
          activities={activities}
          serverEpoch={serverEpoch}
          today={today}
          todos={todos}
          onCorrect={(id) => setRequestEdit({ id, nonce: Date.now() })}
          finishRequest={finishRequest}
        />
        <div className="stack">
          {/* Di HP garis waktu disembunyikan dulu (tombol Lihat); di layar lebar selalu tampil. */}
          <MobileCollapse
            title="Garis waktu hari ini"
            note={showPerson ? "Seluruh tim yang bisa Anda lihat" : "Pekerjaan Anda"}
            label="Garis waktu"
            id="tl-body"
          >
            <Ribbon lanes={lanes} serverEpoch={serverEpoch} isToday viewerName={viewerName} />
          </MobileCollapse>
          {summary}
        </div>
      </div>

      <AgendaPanel agenda={agenda} routines={routines} routineHistory={routineHistory} today={today} busy={running !== null} scope={scope} onScopeChange={setScope} />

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
            onFinish={() => setFinishRequest({ nonce: Date.now() })}
            allowContinue
            busy={running !== null}
          />
        </div>
      </section>
    </div>
  );
}
