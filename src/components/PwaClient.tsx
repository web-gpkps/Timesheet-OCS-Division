"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { OFFLINE_MESSAGE, isOffline, startConnectivity, subscribeOnline } from "@/lib/online";
import { useToast } from "./Toast";

const RECOVERED_MS = 2800;

const WifiOff = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2 8.8a15 15 0 0 1 4-2.6M22 8.8a15 15 0 0 0-9.5-4.7M5 12.9a10 10 0 0 1 3.3-2M19 12.9a10 10 0 0 0-2.4-1.8M8.5 16.4a5 5 0 0 1 7 0M12 20h.01M3 3l18 18" />
  </svg>
);

/**
 * Bagian PWA yang berjalan di browser, dipasang sekali di layout akar:
 *  - mendaftarkan service worker (hanya production; di dev akan mengganggu hot reload),
 *  - pita merah saat offline + atribut `data-offline` di <html> (CSS meredupkan tombol simpan),
 *  - memblokir pengiriman formulir saat offline (useRunner memblokir aksi lain),
 *  - saat tersambung lagi: pita hijau singkat dan data halaman dimuat ulang.
 */
export function PwaClient() {
  const router = useRouter();
  const toast = useToast();
  const offline = useSyncExternalStore(subscribeOnline, isOffline, () => false);
  const [recovered, setRecovered] = useState(false);

  useEffect(() => {
    startConnectivity();
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      const register = () => void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => undefined);
      if (document.readyState === "complete") register();
      else window.addEventListener("load", register, { once: true });
    }
  }, []);

  const wasOffline = useRef(false);
  useEffect(() => {
    const root = document.documentElement;
    if (offline) {
      root.dataset.offline = "on";
      wasOffline.current = true;
      return;
    }
    delete root.dataset.offline;
    // Baru pulih dari offline (bukan muatan awal): segarkan data dan beri kabar singkat.
    if (!wasOffline.current) return;
    wasOffline.current = false;
    setRecovered(true);
    router.refresh();
    const id = setTimeout(() => setRecovered(false), RECOVERED_MS);
    return () => clearTimeout(id);
  }, [offline, router]);

  useEffect(() => {
    if (!offline) return;
    const block = (e: Event) => {
      const form = e.target as HTMLElement | null;
      if (form?.closest?.("[data-offline-ok]")) return;
      e.preventDefault();
      e.stopPropagation();
      toast(OFFLINE_MESSAGE);
    };
    document.addEventListener("submit", block, true);
    return () => document.removeEventListener("submit", block, true);
  }, [offline, toast]);

  if (offline) {
    return (
      <div className="netbar off" role="alert">
        <WifiOff />
        <span><b>Offline.</b> {OFFLINE_MESSAGE}</span>
      </div>
    );
  }
  if (recovered) {
    return (
      <div className="netbar ok" role="status">
        <span><b>Tersambung kembali.</b> Data dimuat ulang.</span>
      </div>
    );
  }
  return null;
}
