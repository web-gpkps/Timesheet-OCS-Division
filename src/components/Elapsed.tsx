"use client";

import { useCallback, useEffect, useRef } from "react";
import { breakMsBetween } from "@/domain/break-time";
import { formatClock, formatElapsed, jakartaNow } from "@/lib/time";
import { useServerNow } from "./use-runner";

/**
 * Lama pekerjaan berjalan, dalam ms: dari cap waktu server bila ada, kalau tidak dari jam mulai WIB.
 * Waktu di dalam jam istirahat tidak dihitung, jadi jamnya berhenti selama istirahat (lihat domain/break-time).
 */
export function elapsedMs(
  running: { startedAt: number | null; startSecs: number; date: string },
  nowEpoch: number,
): number {
  const startEpoch = running.startedAt ?? Date.parse(`${running.date}T00:00:00+07:00`) + running.startSecs * 1000;
  const gross = running.startedAt !== null
    ? nowEpoch - running.startedAt
    : Math.max(0, (jakartaNow(nowEpoch).secs - running.startSecs) * 1000);
  return Math.max(0, gross - breakMsBetween(startEpoch, nowEpoch));
}

/**
 * Jam berjalan yang berdetak tiap detik. Dipisah dari TimerPanel supaya hanya elemen ini yang
 * dirender ulang tiap detik, bukan form dan dialog di sekitarnya.
 */
export function ElapsedClock({
  serverEpoch,
  running,
  stale,
}: {
  serverEpoch: number;
  running: { startedAt: number | null; startSecs: number; date: string };
  stale: boolean;
}) {
  const now = useServerNow(serverEpoch);
  return (
    <div className="clock" role="timer" aria-live="off" aria-label="Lama pekerjaan berjalan">
      {stale ? "--:--:--" : formatElapsed(elapsedMs(running, now))}
    </div>
  );
}

/** Jam dinding WIB di panel Mulai; hiasan, jadi disembunyikan dari pembaca layar. */
export function WallClock({ serverEpoch }: { serverEpoch: number }) {
  const now = useServerNow(serverEpoch);
  return (
    <div className="clock" aria-hidden>
      {formatClock(jakartaNow(now).secs, true)}
    </div>
  );
}

/**
 * Waktu server saat ini untuk dibaca di penangan klik, tanpa membuat pemanggilnya ikut
 * dirender tiap detik. Selisih jam server dan browser diukur ulang tiap `serverEpoch` baru.
 */
export function useServerClock(serverEpoch: number): () => number {
  const base = useRef({ serverEpoch, at: Date.now() });
  useEffect(() => {
    base.current = { serverEpoch, at: Date.now() };
  }, [serverEpoch]);
  return useCallback(() => base.current.serverEpoch + Math.max(0, Date.now() - base.current.at), []);
}
