"use client";

import { useEffect, useRef, useState } from "react";
import type { ActivityOption } from "./ActivitySelect";
import { ExcelButton } from "./ExcelButton";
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
  const [limit, setLimit] = useState(PAGE_SIZE);
  const shown = Math.min(limit, entries.length);
  const remaining = entries.length - shown;
  const status = useRef<HTMLParagraphElement>(null);
  const pressedMore = useRef(false);

  // Tombolnya hilang saat baris terakhir tampil; fokus pindah ke ringkasan supaya tidak jatuh ke <body>.
  // Hanya setelah tombol ditekan: baris yang berkurang karena hapus tidak boleh memindahkan fokus.
  useEffect(() => {
    if (pressedMore.current && remaining === 0) status.current?.focus();
    if (remaining === 0) pressedMore.current = false;
  }, [remaining]);

  return (
    <section className="panel">
      <header>
        <h2>Daftar pekerjaan</h2>
        <ExcelButton href={excelHref} disabled={entries.length === 0} />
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
          // Ringkasan ikut tercetak: kertas yang hanya memuat sebagian baris harus mengatakannya.
          <div className="more">
            <p ref={status} tabIndex={-1} role="status">
              Menampilkan {shown} dari {entries.length} pekerjaan.
            </p>
            {remaining > 0 && <p>Daftar lengkap ada di Unduh CSV, atau tekan Tampilkan lagi sebelum mencetak.</p>}
            {remaining > 0 && (
              <button
                className="btn small no-print"
                onClick={() => { pressedMore.current = true; setLimit(shown + PAGE_SIZE); }}
              >
                Tampilkan {Math.min(PAGE_SIZE, remaining)} lagi
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
