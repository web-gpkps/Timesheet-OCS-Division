"use client";

import { useEffect, useState } from "react";

const SNOOZE_KEY = "ts.install-snoozed";
const SNOOZE_MS = 14 * 24 * 3600_000;

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
declare global {
  interface Window { __installPrompt?: InstallEvent | null }
}

const snoozed = () => {
  try { return Date.now() - Number(localStorage.getItem(SNOOZE_KEY) ?? 0) < SNOOZE_MS; } catch { return false; }
};
const standalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isAndroid = () => /android/i.test(navigator.userAgent);

const ShareIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" /></svg>
);
const PlusIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M12 8v8M8 12h8" /></svg>
);
const MenuIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
);

/**
 * Mengajak memasang Timesheet ke layar utama (hanya di layar sentuh, tidak di komputer). Chrome/Edge/Android memberi
 * dialog pasang bawaan (disimpan oleh skrip di layout); iPhone tidak punya, jadi ditunjukkan langkahnya di Safari.
 * Berupa lembar di atas bilah menu, bukan dialog, supaya halaman di belakangnya tetap bisa dipakai.
 */
export function InstallSheet() {
  const [mode, setMode] = useState<"prompt" | "ios" | "menu" | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (standalone() || snoozed() || !window.matchMedia("(pointer: coarse)").matches) return;
    const decide = () => setMode(window.__installPrompt ? "prompt" : isIos() ? "ios" : isAndroid() ? "menu" : null);
    // Beri waktu sebentar supaya lembar tidak menimpa tampilan pertama, dan supaya Chrome sempat memutuskan.
    const id = setTimeout(() => { decide(); setOpen(true); }, 2500);
    const onReady = () => setMode("prompt");
    const onDone = () => setOpen(false);
    window.addEventListener("ts:installable", onReady);
    window.addEventListener("appinstalled", onDone);
    return () => {
      clearTimeout(id);
      window.removeEventListener("ts:installable", onReady);
      window.removeEventListener("appinstalled", onDone);
    };
  }, []);

  if (!open || !mode) return null;

  const later = () => {
    try { localStorage.setItem(SNOOZE_KEY, String(Date.now())); } catch { /* mode privat: muncul lagi di kunjungan berikut */ }
    setOpen(false);
  };
  const install = async () => {
    const ev = window.__installPrompt;
    if (!ev) return;
    try {
      await ev.prompt();
      if ((await ev.userChoice).outcome === "accepted") setOpen(false);
    } catch { /* browser menolak menampilkan dua kali: anggap terpakai */ }
    window.__installPrompt = null;
    if (mode === "prompt") setMode(isAndroid() ? "menu" : null);
  };

  return (
    <aside className="install-sheet no-print" aria-labelledby="install-title">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="install-icon" src="/icons/icon-192.png" alt="" width={44} height={44} />
      <div className="install-text">
        <h2 id="install-title">Pasang Timesheet di layar utama</h2>
        {mode === "prompt" && <p>Buka dengan satu ketukan, tampil layar penuh seperti aplikasi.</p>}
        {mode === "ios" && (
          <ol className="install-steps">
            <li><ShareIcon />Ketuk tombol Bagikan di Safari</li>
            <li><PlusIcon />Pilih Tambah ke Layar Utama</li>
          </ol>
        )}
        {mode === "menu" && (
          <ol className="install-steps">
            <li><MenuIcon />Buka menu titik tiga di Chrome</li>
            <li><PlusIcon />Pilih Instal aplikasi atau Tambahkan ke layar utama</li>
          </ol>
        )}
        <div className="install-actions">
          {mode === "prompt" && <button type="button" className="btn go small" data-offline-ok onClick={() => void install()}>Pasang</button>}
          <button type="button" className="btn ghost small" data-offline-ok onClick={later}>Nanti saja</button>
        </div>
      </div>
    </aside>
  );
}
