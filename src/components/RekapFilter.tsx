"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

/**
 * Pilihan bulan (Laporan Direksi, Kelengkapan harian) atau tahun (Rekap tahunan) di halaman Rekap. Tidak ada tombol Tampilkan:
 * begitu isian lengkap, halaman langsung memuat periodenya lewat alamat (query string), jadi tautan dan tombol kembali tetap bekerja.
 */
export function RekapFilter({
  tab,
  kind,
  value,
  min,
  max,
}: {
  tab: string;
  kind: "bulan" | "tahun";
  /** Nilai yang sedang tampil: "2026-12" untuk bulan, "2026" untuk tahun. */
  value: string;
  min: number;
  max: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [text, setText] = useState(value);
  const pushed = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Tombol kembali atau tautan tab mengganti nilai: isian ikut. Nilai hasil pilihan kita sendiri dilewati supaya ketikan tidak tertimpa.
  useEffect(() => {
    if (pushed.current === value) return;
    pushed.current = null;
    setText(value);
  }, [value]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  // Tahun yang sedang diketik (0002, 0020, 0202 menuju 2026) di luar jangkauan tidak pernah dikirim.
  const complete = (v: string): boolean => {
    const shape = kind === "bulan" ? /^[0-9]{4}-(0[1-9]|1[0-2])$/ : /^[0-9]{4}$/;
    const year = Number(v.slice(0, 4));
    return shape.test(v) && year >= min && year <= max;
  };

  function go(v: string) {
    if (!complete(v) || v === (pushed.current ?? value)) return;
    pushed.current = v;
    const q = new URLSearchParams({ tab });
    q.set(kind === "bulan" ? "bulan" : "tahun", v);
    startTransition(() => router.push(`/rekap?${q.toString()}`));
  }

  function change(v: string, immediate: boolean) {
    setText(v);
    if (timer.current) clearTimeout(timer.current);
    if (immediate) go(v);
    else timer.current = setTimeout(() => go(v), 450);
  }

  return (
    <form className="filters no-print" aria-busy={pending} onSubmit={(e) => { e.preventDefault(); change(text, true); }}>
      <div className="field">
        <label>
          <span>{kind === "bulan" ? "Bulan" : "Tahun"}</span>
          {kind === "bulan" ? (
            <input
              type="month"
              value={text}
              min={`${min}-01`}
              max={`${max}-12`}
              onChange={(e) => change(e.target.value, false)}
            />
          ) : (
            <input
              type="number"
              value={text}
              min={min}
              max={max}
              onChange={(e) => change(e.target.value, false)}
              onBlur={() => change(text, true)}
            />
          )}
        </label>
      </div>
      <span className="note filters-state" role="status">{pending ? "Memuat…" : ""}</span>
    </form>
  );
}
