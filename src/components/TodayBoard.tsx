"use client";

import { useState } from "react";
import type { ActivityOption } from "./ActivitySelect";
import { DayWatch } from "./DayWatch";
import { EntriesTable } from "./EntriesTable";
import type { EntryRow } from "./EntryDialogs";
import { Ribbon, type RibbonLane } from "./Ribbon";
import { TimerPanel, type RunningInfo } from "./TimerPanel";
import { TodoPanel, type TodoItem } from "./TodoPanel";

/** The working surface of "Hari ini": clock, day ribbon, plan, and the day's entries. */
export function TodayBoard({
  running,
  activities,
  todos,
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

  return (
    <div className="stack">
      <DayWatch serverEpoch={serverEpoch} today={today} />
      <div className="cols">
        <TimerPanel
          running={running}
          activities={activities}
          serverEpoch={serverEpoch}
          today={today}
          onCorrect={(id) => setRequestEdit({ id, nonce: Date.now() })}
        />
        <section className="panel" aria-label="Garis waktu">
          <header>
            <h2>Garis waktu hari ini</h2>
            <span className="note">{showPerson ? "Seluruh tim yang bisa Anda lihat" : "Pekerjaan Anda"}</span>
          </header>
          <Ribbon lanes={lanes} serverEpoch={serverEpoch} isToday viewerName={viewerName} />
        </section>
      </div>

      <div className="cols">
        <TodoPanel todos={todos} activities={activities} today={today} busy={running !== null} />
        {summary}
      </div>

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
            emptyTitle="Belum ada pekerjaan tercatat hari ini."
            emptyHint="Tekan Mulai pada panel jam, atau mulai dari rencana kerja."
            requestEdit={requestEdit}
          />
        </div>
      </section>
    </div>
  );
}
