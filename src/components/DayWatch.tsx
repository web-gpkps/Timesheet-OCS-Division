"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { jakartaNow } from "@/lib/time";
import { useServerNow } from "./use-runner";

/** Tab yang tersembunyi lebih lama dari ini dimuat ulang saat kembali terlihat. */
const HIDDEN_REFRESH_MS = 5 * 60_000;

/**
 * Menjaga halaman "Hari ini" tidak basi: bila tanggal WIB berganti selagi halaman terbuka, atau
 * tab kembali terlihat setelah lama tersembunyi, data server dimuat ulang. Tidak menggambar apa pun.
 */
export function DayWatch({ serverEpoch, today }: { serverEpoch: number; today: string }) {
  const router = useRouter();
  const now = useServerNow(serverEpoch, 15_000);
  // Tanggal yang sudah diminta segarkan, supaya pergantian hari hanya memicu satu permintaan.
  const refreshedFor = useRef<string | null>(null);
  const todayRef = useRef(today);
  todayRef.current = today;

  useEffect(() => {
    if (jakartaNow(now).date === today || refreshedFor.current === today) return;
    refreshedFor.current = today;
    router.refresh();
  }, [now, today, router]);

  useEffect(() => {
    let hiddenAt: number | null = null;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt !== null && Date.now() - hiddenAt >= HIDDEN_REFRESH_MS) {
        // Sama dengan pergantian hari: ketukan jam berikutnya tidak meminta segarkan lagi.
        refreshedFor.current = todayRef.current;
        router.refresh();
      }
      hiddenAt = null;
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [router]);

  return null;
}
