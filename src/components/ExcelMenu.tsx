"use client";

import { useRef, useState } from "react";
import { PeriodFields, useDismiss, usePeriod } from "./PeriodFields";

/**
 * Menu Download Excel untuk Riwayat: pilih rentang (harian, mingguan, bulanan, tahunan) dan tanggal acuannya, bentuknya
 * sama dengan menu Download Report di Rekap. Berkasnya dibuat di server (/riwayat/excel) dengan filter Nama dan Status
 * yang sedang aktif (`filterQuery`); rentang tanggal diambil dari pilihan di menu ini, bukan dari filter Bulan.
 */
export function ExcelMenu({ filterQuery, today, month }: { filterQuery: string; today: string; month: string }) {
  const [open, setOpen] = useState(false);
  const p = usePeriod(today, month, Number(today.slice(0, 4)));
  const box = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), box);
  const href = `/riwayat/excel?${p.qs}${filterQuery ? `&${filterQuery}` : ""}`;

  return (
    <div className="export-menu no-print" ref={box}>
      <button type="button" className="btn small" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        Download Excel <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div role="dialog" aria-label="Download Excel" className="export-list export-panel">
          <PeriodFields p={p} />
          <p className="export-range">Mengikuti filter Nama dan Status di atas.</p>
          <a className="export-go" href={p.valid ? href : undefined} aria-disabled={!p.valid} download onClick={() => setOpen(false)}>
            Download Excel (.xlsx)
          </a>
        </div>
      )}
    </div>
  );
}
