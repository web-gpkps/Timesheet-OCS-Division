"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Jarak minimum antar penyegaran otomatis, supaya data yang tetap basi (Google gagal) tidak membuat perulangan. */
const MIN_GAP_MS = 10_000;
/** Memberi navigasi dan prefetch yang sedang berjalan waktu selesai; penyegaran yang bertabrakan dengannya bisa tidak mengganti layar. */
const SETTLE_MS = 700;
/** Bila penanda ini masih terpasang sesudah selang ini, penyegaran pertama tidak mengganti layar: coba sekali lagi. */
const RETRY_MS = 3_000;
let lastAutoRefresh = 0;

/**
 * Dipasang server hanya bila halaman ini dirender dari data basi. Sekali tampil, ia memuat ulang data halaman
 * (penyegaran latar di server biasanya sudah selesai atau ditunggu), sehingga layar diperbarui tanpa klik.
 * Halaman segar tidak memuat komponen ini lagi, jadi komponen yang masih terpasang berarti penyegaran belum
 * berhasil (atau Google gagal). Paling banyak dua kali per tampilan, dan tidak lebih sering dari `MIN_GAP_MS`
 * antar tampilan.
 */
export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    let refreshed = false;
    const first = setTimeout(() => {
      if (Date.now() - lastAutoRefresh < MIN_GAP_MS) return;
      lastAutoRefresh = Date.now();
      refreshed = true;
      router.refresh();
    }, SETTLE_MS);
    const retry = setTimeout(() => {
      if (refreshed) router.refresh();
    }, RETRY_MS);
    return () => {
      clearTimeout(first);
      clearTimeout(retry);
    };
  }, [router]);
  return null;
}
