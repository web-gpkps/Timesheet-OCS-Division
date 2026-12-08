"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { PeriodFields, usePeriod, type PeriodInit, type PeriodPick } from "./PeriodFields";

/**
 * Filter halaman Riwayat: Semua / Harian / Mingguan / Bulanan / Tahunan dengan tanggal bebas (bentuk sama seperti menu Download
 * Report), lalu Nama dan Status. Tidak ada tombol Terapkan: setiap pilihan langsung menyaring daftar lewat alamat halaman
 * (query string), jadi tautan dan tombol kembali tetap bekerja.
 */
export function HistoryFilters({
  today,
  month,
  initial,
  allInitial,
  people,
  person,
  statuses,
  status,
}: {
  today: string;
  month: string;
  initial: PeriodInit;
  /** Tanpa batas tanggal (bawaan di layar lebar). */
  allInitial: boolean;
  people: readonly string[];
  person: string;
  statuses: readonly string[];
  status: string;
}) {
  const router = useRouter();
  const current = useSearchParams().toString();
  const [pending, startTransition] = useTransition();
  const p = usePeriod(today, month, Number(today.slice(0, 4)), initial);
  const [all, setAll] = useState(allInitial);
  const [nama, setNama] = useState(person);
  const [stat, setStat] = useState(status);

  // Tombol kembali atau tautan mengganti alamat: isian ikut menyesuaikan. Alamat hasil pilihan kita sendiri dilewati, supaya ketikan
  // yang sedang berjalan tidak ditimpa oleh jawaban server yang lebih lama.
  const pushed = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { setPeriode, setTanggal, setBulan, setTahun } = p;
  useEffect(() => {
    if (pushed.current === current) return;
    pushed.current = null;
    setAll(allInitial);
    if (initial.periode) setPeriode(initial.periode);
    if (initial.tanggal) setTanggal(initial.tanggal);
    if (initial.bulan) setBulan(initial.bulan);
    if (initial.tahun) setTahun(initial.tahun);
    setNama(person);
    setStat(status);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  function go(over: Partial<PeriodPick> & { all?: boolean; nama?: string; status?: string }) {
    const s = { all, periode: p.periode, tanggal: p.tanggal, bulan: p.bulan, tahun: p.tahun, nama, status: stat, ...over };
    const q = new URLSearchParams();
    if (s.all) q.set("periode", "semua");
    else {
      q.set("periode", s.periode);
      if (s.periode === "harian" || s.periode === "mingguan") q.set("tanggal", s.tanggal);
      else if (s.periode === "bulanan") q.set("bulan", s.bulan);
      else q.set("tahun", s.tahun);
    }
    if (s.nama) q.set("nama", s.nama);
    if (s.status) q.set("status", s.status);
    const qs = q.toString();
    if (qs === (pushed.current ?? current)) return;
    pushed.current = qs;
    startTransition(() => router.push(`/riwayat?${qs}`));
  }

  return (
    <form className="filters no-print" aria-busy={pending} onSubmit={(e) => e.preventDefault()}>
      <div className="field">
        <div className="ring-period hist-period">
          <PeriodFields
            p={p}
            allOption={{ active: all, onSelect: () => { setAll(true); if (timer.current) clearTimeout(timer.current); go({ all: true }); } }}
            onCommit={(next, immediate) => {
              setAll(false);
              if (timer.current) clearTimeout(timer.current);
              if (immediate) go({ ...next, all: false });
              else timer.current = setTimeout(() => go({ ...next, all: false }), 450);
            }}
          />
        </div>
      </div>
      <div className="field">
        <label>
          <span>Nama</span>
          <select value={nama} onChange={(e) => { setNama(e.target.value); go({ nama: e.target.value }); }}>
            <option value="">Semua</option>
            {people.map((n) => <option key={n}>{n}</option>)}
          </select>
        </label>
      </div>
      <div className="field">
        <label>
          <span>Status</span>
          <select value={stat} onChange={(e) => { setStat(e.target.value); go({ status: e.target.value }); }}>
            <option value="">Semua</option>
            {statuses.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
      </div>
      <span className="note filters-state" role="status">{pending ? "Memuat…" : ""}</span>
    </form>
  );
}
