"use client";

import type { ActivityOption } from "./ActivitySelect";
import { CsvButton } from "./CsvButton";
import { EntriesTable } from "./EntriesTable";
import type { EntryRow } from "./EntryDialogs";

export function HistoryBoard({
  entries,
  activities,
  today,
  viewerName,
  canEditAll,
  editableNames,
  filename,
}: {
  entries: readonly EntryRow[];
  activities: readonly ActivityOption[];
  today: string;
  viewerName: string;
  canEditAll: boolean;
  editableNames: readonly string[];
  filename: string;
}) {
  return (
    <section className="panel">
      <header>
        <h2>Daftar pekerjaan</h2>
        <CsvButton rows={entries} filename={filename} />
      </header>
      <div style={{ paddingTop: 10 }}>
        <EntriesTable
          entries={entries}
          activities={activities}
          today={today}
          viewerName={viewerName}
          canEditAll={canEditAll}
          editableNames={editableNames}
          showPerson
          showDate
          emptyTitle="Tidak ada pekerjaan untuk filter ini."
          emptyHint="Ubah bulan, nama, atau status di atas."
        />
      </div>
    </section>
  );
}
