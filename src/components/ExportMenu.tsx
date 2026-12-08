"use client";

import { useRef, useState } from "react";
import { PeriodFields, useDismiss, usePeriod } from "./PeriodFields";

/**
 * Menu Download Report: pilih jenis laporan (harian, mingguan, bulanan, tahunan) dan tanggal acuannya,
 * lalu unduh sebagai Word (.docx), Excel (.xlsx), PDF (halaman cetak di tab baru), atau PPT (.pptx bertema template).
 */
export function ExportMenu({ today, month, year }: { today: string; month: string; year: number }) {
  const [open, setOpen] = useState(false);
  const p = usePeriod(today, month, year);
  const box = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  useDismiss(open, () => setOpen(false), box);
  const { valid, qs } = p;

  return (
    <div className="export-menu no-print" ref={box}>
      <button className="btn small go" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        Download Report <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div role="dialog" aria-label="Download Report" className="export-list export-panel">
          <PeriodFields p={p} />

          <ul role="list" className="export-formats">
            <li>
              <a href={valid ? `/rekap/word?${qs}` : undefined} aria-disabled={!valid} onClick={close}>
                <b>Word</b>
                <span>.docx berlogo Gapura, bisa disunting</span>
              </a>
            </li>
            <li>
              <a href={valid ? `/rekap/excel?${qs}` : undefined} aria-disabled={!valid} onClick={close}>
                <b>Excel</b>
                <span>.xlsx berlogo Gapura, satu lembar per tabel</span>
              </a>
            </li>
            <li>
              <a href={valid ? `/rekap/pdf?${qs}` : undefined} aria-disabled={!valid} target="_blank" rel="noopener" onClick={close}>
                <b>PDF</b>
                <span>Halaman cetak di tab baru, pilih “Simpan sebagai PDF”</span>
              </a>
            </li>
            <li>
              <a href={valid ? `/rekap/pptx?${qs}` : undefined} aria-disabled={!valid} onClick={close}>
                <b>PPT</b>
                <span>.pptx bertema template perusahaan</span>
              </a>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}
