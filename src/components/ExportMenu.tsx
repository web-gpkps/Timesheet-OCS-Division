"use client";

import { useEffect, useRef, useState } from "react";
import { formatDateShort, monthName, weekRange } from "@/lib/time";

type Periode = "harian" | "mingguan" | "bulanan" | "tahunan";

const PERIODES: { key: Periode; label: string }[] = [
  { key: "harian", label: "Harian" },
  { key: "mingguan", label: "Mingguan" },
  { key: "bulanan", label: "Bulanan" },
  { key: "tahunan", label: "Tahunan" },
];

/**
 * Menu Download Report: pilih jenis laporan (harian, mingguan, bulanan, tahunan) dan tanggal acuannya,
 * lalu unduh sebagai Word (.docx), Excel (.xlsx), PDF (halaman cetak di tab baru), atau PPT (.pptx bertema template).
 */
export function ExportMenu({ today, month, year }: { today: string; month: string; year: number }) {
  const [open, setOpen] = useState(false);
  const [periode, setPeriode] = useState<Periode>("bulanan");
  const [tanggal, setTanggal] = useState(today);
  const [bulan, setBulan] = useState(month);
  const [tahun, setTahun] = useState(String(year));
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const valid =
    periode === "harian" || periode === "mingguan"
      ? /^\d{4}-\d{2}-\d{2}$/.test(tanggal)
      : periode === "bulanan"
        ? /^\d{4}-\d{2}$/.test(bulan)
        : /^\d{4}$/.test(tahun);

  const query = new URLSearchParams({ periode });
  if (periode === "harian" || periode === "mingguan") query.set("tanggal", tanggal);
  else if (periode === "bulanan") query.set("bulan", bulan);
  else query.set("tahun", tahun);
  const qs = query.toString();

  let cakupan = "";
  if (valid) {
    if (periode === "harian") cakupan = formatDateShort(tanggal);
    else if (periode === "mingguan") {
      const w = weekRange(tanggal);
      cakupan = `Senin ${formatDateShort(w.from)} sampai Minggu ${formatDateShort(w.to)}`;
    } else if (periode === "bulanan") cakupan = `${monthName(Number(bulan.slice(5, 7)) - 1)} ${bulan.slice(0, 4)}`;
    else cakupan = `Januari sampai Desember ${tahun}`;
  }

  const close = () => setOpen(false);

  return (
    <div className="export-menu no-print" ref={box}>
      <button className="btn small go" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        Download Report <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div role="dialog" aria-label="Download Report" className="export-list export-panel">
          <div className="export-periods" role="radiogroup" aria-label="Jenis laporan">
            {PERIODES.map((p) => (
              <button
                key={p.key}
                type="button"
                role="radio"
                aria-checked={periode === p.key}
                className={periode === p.key ? "on" : undefined}
                onClick={() => setPeriode(p.key)}
              >
                {p.label}
              </button>
            ))}
          </div>

          <label className="export-date">
            <span>
              {periode === "harian" ? "Tanggal" : periode === "mingguan" ? "Tanggal dalam minggu itu" : periode === "bulanan" ? "Bulan" : "Tahun"}
            </span>
            {(periode === "harian" || periode === "mingguan") && (
              <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} />
            )}
            {periode === "bulanan" && <input type="month" value={bulan} onChange={(e) => setBulan(e.target.value)} />}
            {periode === "tahunan" && (
              <input type="number" value={tahun} min={2020} max={2100} onChange={(e) => setTahun(e.target.value)} />
            )}
          </label>
          <p className="export-range">{valid ? `Mencakup ${cakupan}.` : "Isi tanggalnya dulu."}</p>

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
