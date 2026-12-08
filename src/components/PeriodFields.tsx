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

export interface PeriodInit {
  periode?: Periode;
  tanggal?: string;
  bulan?: string;
  tahun?: string;
}

/**
 * Pilihan rentang laporan (harian, mingguan, bulanan, tahunan) berikut tanggal acuannya. Dipakai bersama oleh menu
 * Download Report (Rekap), menu Download Excel dan filter periode Riwayat, ringkasan Hari ini, supaya bentuk dan aturannya sama.
 */
export function usePeriod(today: string, month: string, year: number, initial: Periode | PeriodInit = "bulanan") {
  const start: PeriodInit = typeof initial === "string" ? { periode: initial } : initial;
  const [periode, setPeriode] = useState<Periode>(start.periode ?? "bulanan");
  const [tanggal, setTanggal] = useState(start.tanggal ?? today);
  const [bulan, setBulan] = useState(start.bulan ?? month);
  const [tahun, setTahun] = useState(start.tahun ?? String(year));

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

export interface PeriodPick {
  periode: Periode;
  tanggal: string;
  bulan: string;
  tahun: string;
}

/**
 * Pilihan rentang berikut tanggal acuannya.
 * `allOption`: tombol "Semua" di depan (tanpa batas tanggal), dipakai Riwayat dan Download Excel.
 * `onCommit`: dipanggil begitu pilihan berubah (tombol periode ditekan, tanggal atau bulan dipilih, tahun diselesaikan lewat Enter atau
 * pindah isian), supaya halaman bisa langsung menyaring tanpa tombol Terapkan.
 */
export function PeriodFields({
  p,
  allOption,
  onCommit,
}: {
  p: PeriodState;
  allOption?: { active: boolean; onSelect: () => void };
  onCommit?: (next: PeriodPick) => void;
}) {
  const { periode, valid, cakupan } = p;
  const all = allOption?.active ?? false;
  const cur: PeriodPick = { periode, tanggal: p.tanggal, bulan: p.bulan, tahun: p.tahun };
  return (
    <>
      <div className={`export-periods${allOption ? " has-all" : ""}`} role="radiogroup" aria-label="Jenis laporan">
        {allOption && (
          <button type="button" role="radio" aria-checked={all} className={all ? "on" : undefined} onClick={allOption.onSelect}>
            Semua
          </button>
        )}
        {PERIODES.map((o) => (
          <button
            key={o.key}
            type="button"
            role="radio"
            aria-checked={!all && periode === o.key}
            className={!all && periode === o.key ? "on" : undefined}
            onClick={() => {
              p.setPeriode(o.key);
              onCommit?.({ ...cur, periode: o.key });
            }}
          >
            {o.label}
          </button>
        ))}
      </div>

      {all ? (
        <p className="export-range export-all">Menampilkan seluruh riwayat, tanpa batas tanggal.</p>
      ) : (
        <>
          <label className="export-date">
            <span>
              {periode === "harian" ? "Tanggal" : periode === "mingguan" ? "Tanggal dalam minggu itu" : periode === "bulanan" ? "Bulan" : "Tahun"}
            </span>
            {(periode === "harian" || periode === "mingguan") && (
              <input
                type="date"
                value={p.tanggal}
                onChange={(e) => {
                  p.setTanggal(e.target.value);
                  if (/^d{4}-d{2}-d{2}$/.test(e.target.value)) onCommit?.({ ...cur, tanggal: e.target.value });
                }}
              />
            )}
            {periode === "bulanan" && (
              <input
                type="month"
                value={p.bulan}
                onChange={(e) => {
                  p.setBulan(e.target.value);
                  if (/^d{4}-d{2}$/.test(e.target.value)) onCommit?.({ ...cur, bulan: e.target.value });
                }}
              />
            )}
            {periode === "tahunan" && (
              <input
                type="number"
                value={p.tahun}
                min={2020}
                max={2100}
                onChange={(e) => p.setTahun(e.target.value)}
                onBlur={() => /^d{4}$/.test(p.tahun) && onCommit?.(cur)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && /^d{4}$/.test(p.tahun)) {
                    e.preventDefault();
                    onCommit?.(cur);
                  }
                }}
              />
            )}
          </label>
          <p className="export-range">{valid ? `Mencakup ${cakupan}.` : "Isi tanggalnya dulu."}</p>
        </>
      )}
    </>
  );
}
