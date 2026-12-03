"use client";

import { formatClock } from "@/lib/time";
import type { EntryRow } from "./EntryDialogs";

/** A cell that starts with = + - @ would run as a formula when the file is opened in Excel. */
const cell = (value: string | number): string => {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

export function CsvButton({ rows, filename }: { rows: readonly EntryRow[]; filename: string }) {
  const download = () => {
    const header = ["Tanggal", "Nama", "Kegiatan", "Uraian", "Jam mulai", "Jam selesai", "Durasi (jam)", "Status", "Link evidence", "Catatan"];
    const lines = [header.map(cell).join(",")];
    for (const r of rows) {
      lines.push(
        [
          r.date, r.name, r.activity, r.description,
          r.startSecs === null ? "" : formatClock(r.startSecs),
          r.endSecs === null ? "" : formatClock(r.endSecs),
          r.hours ?? "", r.status, r.links.join(" "), r.note,
        ].map(cell).join(","),
      );
    }
    // BOM so Excel reads UTF-8 names correctly.
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    // Safari mulai mengunduh setelah handler selesai; mencabut URL seketika bisa menghasilkan berkas kosong.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  return (
    <button className="btn small no-print" onClick={download} disabled={rows.length === 0}>
      Unduh CSV
    </button>
  );
}
