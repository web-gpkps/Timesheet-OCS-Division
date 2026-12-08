"use client";

import { useEffect, useState, type RefObject } from "react";
import { formatDateShort, monthName, weekRange } from "@/lib/time";

export type Periode = "harian" | "mingguan" | "bulanan" | "tahunan";

const PERIODES: { key: Periode; label: string }[] = [
  { key: "harian", label: "Harian" },
  { key: "mingguan", label: "Mingguan" },
  { key: "bulanan", label: "Bulanan" },
  { key: "tahunan", label: "Tahunan" },
];

/**
 * Pilihan rentang laporan (harian, mingguan, bulanan, tahunan) berikut tanggal acuannya. Dipakai bersama oleh menu
 * Download Report (Rekap) dan menu Download Excel (Riwayat) supaya bentuk dan aturannya sama.
 */
export function usePeriod(today: string, month: string, year: number) {
  const [periode, setPeriode] = useState<Periode>("bulanan");
  const [tanggal, setTanggal] = useState(today);
  const [bulan, setBulan] = useState(month);
  const [tahun, setTahun] = useState(String(year));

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

  let cakupan = "";
  if (valid) {
    if (periode === "harian") cakupan = formatDateShort(tanggal);
    else if (periode === "mingguan") {
      const w = weekRange(tanggal);
      cakupan = `Senin ${formatDateShort(w.from)} sampai Minggu ${formatDateShort(w.to)}`;
    } else if (periode === "bulanan") cakupan = `${monthName(Number(bulan.slice(5, 7)) - 1)} ${bulan.slice(0, 4)}`;
    else cakupan = `Januari sampai Desember ${tahun}`;
  }

  return { periode, setPeriode, tanggal, setTanggal, bulan, setBulan, tahun, setTahun, valid, qs: query.toString(), cakupan };
}

export type PeriodState = ReturnType<typeof usePeriod>;

/** Menutup panel saat mengetuk di luar kotak atau menekan Escape. */
export function useDismiss(open: boolean, close: () => void, box: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close, box]);
}

export function PeriodFields({ p }: { p: PeriodState }) {
  const { periode, valid, cakupan } = p;
  return (
    <>
      <div className="export-periods" role="radiogroup" aria-label="Jenis laporan">
        {PERIODES.map((o) => (
          <button
            key={o.key}
            type="button"
            role="radio"
            aria-checked={periode === o.key}
            className={periode === o.key ? "on" : undefined}
            onClick={() => p.setPeriode(o.key)}
          >
            {o.label}
          </button>
        ))}
      </div>

      <label className="export-date">
        <span>
          {periode === "harian" ? "Tanggal" : periode === "mingguan" ? "Tanggal dalam minggu itu" : periode === "bulanan" ? "Bulan" : "Tahun"}
        </span>
        {(periode === "harian" || periode === "mingguan") && (
          <input type="date" value={p.tanggal} onChange={(e) => p.setTanggal(e.target.value)} />
        )}
        {periode === "bulanan" && <input type="month" value={p.bulan} onChange={(e) => p.setBulan(e.target.value)} />}
        {periode === "tahunan" && (
          <input type="number" value={p.tahun} min={2020} max={2100} onChange={(e) => p.setTahun(e.target.value)} />
        )}
      </label>
      <p className="export-range">{valid ? `Mencakup ${cakupan}.` : "Isi tanggalnya dulu."}</p>
    </>
  );
}
