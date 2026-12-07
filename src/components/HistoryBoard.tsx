"use client";

import type { ActivityOption } from "./ActivitySelect";
import { ExcelButton } from "./ExcelButton";
import { EntriesTable } from "./EntriesTable";
import type { EntryRow } from "./EntryDialogs";

export function HistoryBoard({
  entries,
  activities,
  today,
  viewerName,
  canEditAll,
  editableNames,
  excelHref,
}: {
  entries: readonly EntryRow[];
  activities: readonly ActivityOption[];
  today: string;
  viewerName: string;
  canEditAll: boolean;
  editableNames: readonly string[];
  excelHref: string;
}) {
  return (
    <section className="panel">
      <header>
        <h2>Daftar pekerjaan</h2>
        <ExcelButton href={excelHref} disabled={entries.length === 0} />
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
