"use client";

import { useState } from "react";
import type { Routine } from "@/domain/jadwal";
import type { ActivityOption } from "./ActivitySelect";
import { AgendaPanel, type AgendaItem, type RoutineHistoryItem } from "./AgendaPanel";
import { DayWatch } from "./DayWatch";
import { EntriesTable } from "./EntriesTable";
import type { EntryRow } from "./EntryDialogs";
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
}) {
  const [requestEdit, setRequestEdit] = useState<{ id: string; nonce: number } | null>(null);
  const [finishRequest, setFinishRequest] = useState<{ nonce: number } | null>(null);
  const [showTimeline, setShowTimeline] = useState(false);

  return (
    <div className="stack">
      <DayWatch serverEpoch={serverEpoch} today={today} />
      <div className="cols">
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
          {/* Di HP garis waktu disembunyikan dulu (tombol Lihat); di layar lebar selalu tampil. Pengaturan hanya lewat CSS. */}
          <section className={`panel tl-panel${showTimeline ? "" : " tl-collapsed"}`} aria-label="Garis waktu">
            <header>
              <h2>Garis waktu hari ini</h2>
              <span className="note">{showPerson ? "Seluruh tim yang bisa Anda lihat" : "Pekerjaan Anda"}</span>
              <button type="button" className="btn small ghost tl-toggle" aria-expanded={showTimeline} aria-controls="tl-body" onClick={() => setShowTimeline((v) => !v)}>
                {showTimeline ? "Sembunyikan" : "Lihat"}
              </button>
            </header>
            <div id="tl-body" className="tl-body">
              <Ribbon lanes={lanes} serverEpoch={serverEpoch} isToday viewerName={viewerName} />
            </div>
          </section>
          {summary}
        </div>
      </div>

      <AgendaPanel agenda={agenda} routines={routines} routineHistory={routineHistory} today={today} busy={running !== null} />

      <section className="panel" aria-label="Pekerjaan hari ini">
        <header>
          <h2>Pekerjaan hari ini</h2>
          <span className="note">{entries.length} entri</span>
        </header>
        <div style={{ paddingTop: 10 }}>
          <EntriesTable
            entries={entries}
            activities={activities}
            today={today}
            viewerName={viewerName}
            canEditAll={canEditAll}
            editableNames={editableNames}
            showPerson={showPerson}
            showDate={false}
            dimDone
            emptyTitle="Belum ada pekerjaan tercatat hari ini."
            emptyHint="Tekan Mulai pada panel jam, atau mulai dari rencana kerja."
            requestEdit={requestEdit}
            onFinish={() => setFinishRequest({ nonce: Date.now() })}
          />
        </div>
      </section>
    </div>
  );
}
