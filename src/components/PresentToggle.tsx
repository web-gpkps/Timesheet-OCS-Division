"use client";

import { useEffect, useState } from "react";

const KEY = "ocs-present";

/**
 * Tombol Mode presentasi di bilah atas. Mode ini hanya mengatur tampilan (atribut `data-present` di <html>,
 * gayanya di globals.css): huruf dan grafik diperbesar, tombol ubah/ekspor disembunyikan, halaman tetap digulir ke bawah.
 * Disimpan per tab (sessionStorage) supaya tetap menyala saat pindah halaman; Esc atau tombol yang sama untuk keluar.
 */
export function PresentToggle() {
  const [on, setOn] = useState(false);

  useEffect(() => {
    setOn(document.documentElement.dataset.present === "on");
  }, []);

  const apply = (next: boolean, fullscreen: boolean) => {
    setOn(next);
    if (next) document.documentElement.dataset.present = "on";
    else delete document.documentElement.dataset.present;
    try {
      if (next) sessionStorage.setItem(KEY, "1");
      else sessionStorage.removeItem(KEY);
    } catch {
      /* penyimpanan dimatikan: mode tetap jalan untuk halaman ini */
    }
    if (!fullscreen) return;
    if (next) document.documentElement.requestFullscreen?.().catch(() => undefined);
    else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => undefined);
  };

  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") apply(false, true);
    };
    // Esc di layar penuh dipegang browser: ikut keluar dari mode presentasi.
    const onFs = () => {
      if (!document.fullscreenElement) apply(false, false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, [on]);

  return (
    <button
      type="button"
      className="btn small present-toggle"
      aria-pressed={on}
      onClick={() => apply(!on, true)}
      title={on ? "Keluar dari mode presentasi (Esc)" : "Perbesar tampilan untuk dipresentasikan"}
    >
      {on ? "Keluar presentasi" : "Mode presentasi"}
    </button>
  );
}
