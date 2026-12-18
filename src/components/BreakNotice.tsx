"use client";

import { useEffect, useState } from "react";
import { breakLabel, inBreak } from "@/domain/break-time";
import { jakartaNow } from "@/lib/time";
import { useServerNow } from "./use-runner";

/**
 * Penanda biru berkedip selama jam istirahat (ada pekerjaan berjalan atau tidak): timer tidak menghitung waktu istirahat.
 * Hanya saat pengembangan lokal, alamat dengan `?uji-istirahat` memaksa penanda tampil supaya mudah dilihat di jam berapa pun.
 */
export function BreakNotice({ serverEpoch }: { serverEpoch: number }) {
  const now = useServerNow(serverEpoch, 15_000);
  const [forced, setForced] = useState(false);
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") setForced(new URLSearchParams(window.location.search).has("uji-istirahat"));
  }, []);
  const { date, secs } = jakartaNow(now);
  if (!forced && !inBreak(date, secs)) return null;
  return (
    <span className="break-notice" role="status">
      <i aria-hidden />
      Jam istirahat {breakLabel(date)}. Sistem tidak membaca timer istirahat.
    </span>
  );
}
