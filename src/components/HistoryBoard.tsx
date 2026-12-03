"use client";

import { useEffect, useRef, useState } from "react";
import type { ActivityOption } from "./ActivitySelect";
import { CsvButton } from "./CsvButton";
import { EntriesTable } from "./EntriesTable";
import type { EntryRow } from "./EntryDialogs";

/** Rows drawn at first and per press of "Tampilkan lagi". A month can hold 500+ rows (9,000+ DOM nodes). */
export const PAGE_SIZE = 100;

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
  const [limit, setLimit] = useState(PAGE_SIZE);
  const shown = Math.min(limit, entries.length);
  const remaining = entries.length - shown;
  const status = useRef<HTMLParagraphElement>(null);
  const hadMore = useRef(false);

  // Tombolnya hilang saat baris terakhir tampil; fokus pindah ke ringkasan supaya tidak jatuh ke <body>.
  useEffect(() => {
    if (hadMore.current && remaining === 0) status.current?.focus();
    hadMore.current = remaining > 0;
  }, [remaining]);

  return (
    <section className="panel">
      <header>
        <h2>Daftar pekerjaan</h2>
        {/* CSV dan angka KPI memakai seluruh baris, bukan hanya yang tergambar. */}
        <CsvButton rows={entries} filename={filename} />
      </header>
      <div style={{ paddingTop: 10 }}>
        <EntriesTable
          entries={entries.slice(0, shown)}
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
        {entries.length > PAGE_SIZE && (
          <div className="more no-print">
            <p ref={status} tabIndex={-1} role="status">
              Menampilkan {shown} dari {entries.length} pekerjaan.
            </p>
            {remaining > 0 && (
              <button className="btn small" onClick={() => setLimit(shown + PAGE_SIZE)}>
                Tampilkan {Math.min(PAGE_SIZE, remaining)} lagi
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
