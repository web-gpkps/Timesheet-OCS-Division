"use client";

import { useRef, useState } from "react";
import { PeriodFields, useDismiss, usePeriod, type PeriodInit } from "./PeriodFields";

/**
 * Menu Download Excel untuk Riwayat: pilih rentang (harian, mingguan, bulanan, tahunan) dan tanggal acuannya, bentuknya
 * sama dengan menu Download Report di Rekap. Berkasnya dibuat di server (/riwayat/excel) dengan filter Nama dan Status
 * yang sedang aktif (`filterQuery`); rentang tanggal diambil dari pilihan di menu ini, bukan dari filter Bulan.
 */
export function ExcelMenu({
  filterQuery,
  today,
  month,
  initial,
  allInitial = false,
}: {
  filterQuery: string;
  today: string;
  month: string;
  initial?: PeriodInit;
  /** Riwayat sedang menampilkan semua: unduhan mulai dari Semua juga. */
  allInitial?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const p = usePeriod(today, month, Number(today.slice(0, 4)), initial);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), box);
  const [all, setAll] = useState(allInitial);
  const href = `/riwayat/excel?${all ? "periode=semua" : p.qs}${filterQuery ? `&${filterQuery}` : ""}`;

  return (
    <div className="export-menu no-print" ref={box}>
      <button type="button" className="btn small" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        Download Excel <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div role="dialog" aria-label="Download Excel" className="export-list export-panel">
          <PeriodFields p={p} allOption={{ active: all, onSelect: () => setAll(true) }} onCommit={() => setAll(false)} />
          <p className="export-range">Mengikuti filter Nama dan Status di atas.</p>
          <a className="export-go" href={all || p.valid ? href : undefined} aria-disabled={!all && !p.valid} download onClick={() => setOpen(false)}>
            Download Excel (.xlsx)
          </a>
        </div>
      )}
    </div>
  );
}
