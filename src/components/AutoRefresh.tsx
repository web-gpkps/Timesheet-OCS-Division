"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Jarak minimum antar penyegaran otomatis, supaya data yang tetap basi (Google gagal) tidak membuat perulangan. */
const MIN_GAP_MS = 10_000;
let lastAutoRefresh = 0;

/**
 * Dipasang server hanya bila halaman ini dirender dari data basi. Sekali tampil, ia memuat ulang data halaman
 * (penyegaran latar di server biasanya sudah selesai atau ditunggu), sehingga layar diperbarui tanpa klik.
 */
export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    if (Date.now() - lastAutoRefresh < MIN_GAP_MS) return;
    lastAutoRefresh = Date.now();
    router.refresh();
  }, [router]);
  return null;
}
