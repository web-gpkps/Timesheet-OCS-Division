"use client";

import { useEffect, useState } from "react";

const SNOOZE_KEY = "ts.install-snoozed";
const WELCOME_KEY = "ts.install-welcomed";
const SNOOZE_MS = 14 * 24 * 3600_000;

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
declare global {
  interface Window { __installPrompt?: InstallEvent | null }
}

const snoozed = () => {
  try { return Date.now() - Number(localStorage.getItem(SNOOZE_KEY) ?? 0) < SNOOZE_MS; } catch { return false; }
};
const welcomed = () => {
  try { return localStorage.getItem(WELCOME_KEY) !== null; } catch { return true; }
};
const markWelcomed = () => {
  try { localStorage.setItem(WELCOME_KEY, "1"); } catch { /* mode privat: dialog muncul lagi di kunjungan berikut */ }
};
const standalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isAndroid = () => /android/i.test(navigator.userAgent);
/** Laptop/PC: penunjuk berupa mouse. Di sini hanya Chrome/Edge yang bisa memasang (lewat dialog pasang bawaan); Safari/Firefox desktop tidak diajak. */
const isDesktop = () => !window.matchMedia("(pointer: coarse)").matches;

const LaptopIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="11" rx="1.5" /><path d="M2 20h20" /></svg>
);
const PhoneIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M11 18.5h2" /></svg>
);
const CloseIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
);
const ShareIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" /></svg>
);
const PlusIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M12 8v8M8 12h8" /></svg>
);
const MenuIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
);

/** Tombol Bagikan ada di bilah bawah Safari iPhone; di iPad dan di Chrome/Firefox/Edge iOS ada di bilah alamat (atas). */
const shareAtTop = () => /ipad/i.test(navigator.userAgent) || navigator.platform === "MacIntel" || /crios|fxios|edgios/i.test(navigator.userAgent);

/** Panduan iPhone/iPad: tiga langkah bernomor dengan tiruan tampilan iOS, plus panah yang menunjuk tombol Bagikan. */
function IosGuide() {
  const top = shareAtTop();
  return (
    <>
      <ol className="ios-steps">
        <li>
          <span className="ios-num" aria-hidden="true">1</span>
          <div>
            <b>Ketuk Bagikan <span className="ios-chip"><ShareIcon /></span></b>
            <small>{top
              ? "Ada di bilah alamat, pojok kanan atas."
              : "Di Safari terbaru: ketuk ikon di sisi kiri kolom alamat (bawah layar), lalu pilih Bagikan. Di Safari lama: tombol Bagikan ada di bilah bawah, atau lewat titik tiga."}</small>
          </div>
        </li>
        <li>
          <span className="ios-num" aria-hidden="true">2</span>
          <div>
            <b>Geser menu ke atas, ketuk:</b>
            <span className="ios-row">Tambah ke Layar Utama <PlusIcon /></span>
          </div>
        </li>
        <li>
          <span className="ios-num" aria-hidden="true">3</span>
          <div>
            <b>Ketuk <span className="ios-add">Tambah</span> di pojok kanan atas</b>
            <small>Biarkan &quot;Buka sebagai Aplikasi Web&quot; menyala. Ikon Productivity Dashboard Unit OCS lalu muncul di layar utama.</small>
          </div>
        </li>
      </ol>
    </>
  );
}

/**
 * Ajakan pasang aplikasi (HP/tablet dan laptop/PC dengan logika yang sama; di laptop hanya muncul bila Chrome/Edge sudah memberi
 * dialog pasang bawaan, hasilnya pintasan di desktop/menu Start yang membuka web dalam jendela sendiri). Saat pertama kali pengguna membuka situs, dialog
 * "Instal aplikasi" terbuka sendiri (Android dan iPhone/iPad). Chrome melarang dialog pasang bawaan terbuka tanpa
 * ketukan, jadi dialog buatan kita yang tampil lebih dulu dan tombol Instal di dalamnya yang memanggil dialog bawaan.
 * Sesudah ditutup (Nanti / Instal / Mengerti) tidak terbuka sendiri lagi; yang tersisa hanya tombol pil di bawah.
 *
 * Tombol pil "Install App". Android/Chrome: satu ketukan memanggil dialog
 * pasang bawaan (disimpan oleh skrip di layout) lalu aplikasi langsung terpasang di layar utama. iPhone/iPad tidak
 * mengizinkan pemasangan lewat kode (aturan Apple), jadi ketukan menampilkan dua langkah singkat di Safari. Bila Chrome
 * belum memberi dialog pasang, ketukan menampilkan langkah lewat menu Chrome. Tombol x menyembunyikannya 14 hari.
 */
export function InstallSheet() {
  const [open, setOpen] = useState(false);
  const [welcome, setWelcome] = useState(false);
  const [help, setHelp] = useState<"ios" | "menu" | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (standalone() || snoozed()) return;
    // Beri waktu sebentar supaya tombol tidak menimpa tampilan pertama, dan supaya Chrome sempat memutuskan.
    const show = () => {
      if (!(window.__installPrompt || isIos() || isAndroid())) return;
      setOpen(true);
      if (!welcomed()) setWelcome(true);
    };
    const id = setTimeout(show, 1500);
    const onReady = () => { clearTimeout(id); show(); };
    const onDone = () => { setOpen(false); setWelcome(false); setHelp(null); };
    window.addEventListener("ts:installable", onReady);
    window.addEventListener("appinstalled", onDone);
    return () => {
      clearTimeout(id);
      window.removeEventListener("ts:installable", onReady);
      window.removeEventListener("appinstalled", onDone);
    };
  }, []);

  if (!open) return null;
  const desktop = isDesktop();

  const dismiss = () => {
    try { localStorage.setItem(SNOOZE_KEY, String(Date.now())); } catch { /* mode privat: muncul lagi di kunjungan berikut */ }
    setOpen(false);
    setHelp(null);
  };
  // Dialog sambutan ditutup: tidak terbuka sendiri lagi, tombol pil tetap ada untuk memasang kapan saja.
  const closeWelcome = () => { markWelcomed(); setWelcome(false); setHelp(null); };
  const install = async () => {
    if (busy) return;
    // Chrome Android kadang baru memberi dialog pasang beberapa detik setelah halaman dibuka: tunggu sebentar sebelum menyerah.
    if (!window.__installPrompt && isAndroid()) {
      setBusy(true);
      await new Promise<void>((done) => {
        const t = setTimeout(done, 3000);
        window.addEventListener("ts:installable", () => { clearTimeout(t); done(); }, { once: true });
      });
      setBusy(false);
    }
    const ev = window.__installPrompt;
    if (ev) {
      window.__installPrompt = null; // dialog hanya boleh dipanggil sekali per kejadian
      try {
        await ev.prompt();
        if ((await ev.userChoice).outcome === "accepted") setOpen(false);
        closeWelcome();
      } catch { /* browser menolak menampilkan: tunjukkan langkah manual */ setHelp("menu"); }
      return;
    }
    setHelp(isIos() ? "ios" : "menu");
  };

  const manualSteps = desktop ? (
    <ol className="install-steps">
      <li><MenuIcon />Klik ikon Instal di ujung kanan kolom alamat, atau buka menu titik tiga browser</li>
      <li><PlusIcon />Pilih Instal. Chrome: Transmisikan, simpan, dan bagikan &gt; Instal halaman. Edge: Aplikasi &gt; Instal situs ini</li>
    </ol>
  ) : (
    <ol className="install-steps">
      <li><MenuIcon />Buka menu titik tiga di Chrome</li>
      <li><PlusIcon />Pilih Instal aplikasi atau Tambahkan ke layar utama</li>
    </ol>
  );

  if (welcome) {
    const ios = isIos();
    const steps = help ?? (ios ? "ios" : null);
    return (
      <div className="install-modal no-print" onClick={closeWelcome}>
        <section className="install-dialog" role="dialog" aria-modal="true" aria-labelledby="install-title" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === "Escape") closeWelcome(); }}>
          <h2 id="install-title">{ios ? "Pasang aplikasi" : "Instal aplikasi"}</h2>
          <div className="install-app">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="install-icon" src="/icons/icon-192.png" alt="" width={48} height={48} />
            <div>
              <b>Productivity Dashboard Unit OCS</b>
              <span>{window.location.host}</span>
            </div>
          </div>
          {steps === "ios" ? (
            <IosGuide />
          ) : steps ? (
            manualSteps
          ) : (
            <p>{desktop
              ? "Pasang di komputer supaya Productivity Dashboard Unit OCS terbuka dari ikon di desktop atau menu Start, dalam jendela sendiri."
              : "Pasang di layar utama supaya Productivity Dashboard Unit OCS terbuka seperti aplikasi: lebih cepat dan layar penuh."}</p>
          )}
          <div className="install-dialog-actions">
            {steps ? (
              <button type="button" className="install-btn primary" data-offline-ok autoFocus onClick={closeWelcome}>Mengerti</button>
            ) : (
              <>
                <button type="button" className="install-btn" data-offline-ok onClick={closeWelcome}>Nanti</button>
                <button type="button" className="install-btn primary" data-offline-ok autoFocus disabled={busy} onClick={() => void install()}>{busy ? "Menyiapkan..." : "Instal"}</button>
              </>
            )}
          </div>
        </section>
      </div>
    );
  }

  if (help) {
    return (
      <aside className="install-sheet no-print" aria-labelledby="install-title">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="install-icon" src="/icons/icon-192.png" alt="" width={44} height={44} />
        <div className="install-text">
          <h2 id="install-title">{desktop ? "Pasang Productivity Dashboard Unit OCS di komputer" : "Pasang Productivity Dashboard Unit OCS di layar utama"}</h2>
          {help === "ios" ? <IosGuide /> : manualSteps}
          <div className="install-actions">
            <button type="button" className="btn ghost small" data-offline-ok onClick={() => setHelp(null)}>Mengerti</button>
          </div>
        </div>
      </aside>
    );
  }

  return (
    <div className="install-pill no-print" role="group" aria-label="Pasang aplikasi">
      <button type="button" className="install-go" data-offline-ok onClick={() => void install()}>
        {desktop ? <LaptopIcon /> : <PhoneIcon />}
        <span>{busy ? "Menyiapkan..." : "Install App"}</span>
      </button>
      <button type="button" className="install-x" data-offline-ok onClick={dismiss} aria-label="Sembunyikan ajakan pasang aplikasi">
        <CloseIcon />
      </button>
    </div>
  );
}
