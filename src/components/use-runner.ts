"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import type { ActionResult } from "@/app/actions";

export type Errors = Record<string, string>;

/**
 * Runs a server action, then refreshes the page's server data so every number on screen
 * comes from the sheet again rather than from local guesses.
 */
export function useRunner() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Errors>({});

  const run = useCallback(
    (work: () => Promise<ActionResult>, onOk?: () => void) => {
      startTransition(async () => {
        setErrors({});
        let result: ActionResult;
        try {
          result = await work();
        } catch {
          result = { ok: false, errors: { form: "Koneksi terputus. Periksa jaringan lalu coba lagi." } };
        }
        if (result.ok) {
          onOk?.();
          router.refresh();
        } else {
          setErrors(result.errors);
        }
      });
    },
    [router],
  );

  return { pending, errors, run, clear: () => setErrors({}) };
}

/**
 * Server time ticks locally between refreshes. The offset between the server's clock and
 * this browser's is re-measured every time the server sends a new page (`serverEpoch`
 * changes), so a stale tick can never put "now" before something the server just stamped.
 */
export function useServerNow(serverEpoch: number, intervalMs = 1000): number {
  const [now, setNow] = useState(serverEpoch);
  useEffect(() => {
    const offset = serverEpoch - Date.now();
    setNow(serverEpoch);
    const id = setInterval(() => setNow(Math.max(serverEpoch, Date.now() + offset)), intervalMs);
    return () => clearInterval(id);
  }, [serverEpoch, intervalMs]);
  return now;
}
