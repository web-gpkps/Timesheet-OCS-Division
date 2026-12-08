"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import type { ActionResult } from "@/app/actions";
import { OFFLINE_MESSAGE, isOffline } from "@/lib/online";
import { useToast } from "./Toast";

export type Errors = Record<string, string>;

/** Perilaku tambahan per pemanggilan. Tanpa opsi, `run` berperilaku persis seperti sebelumnya. */
export interface RunOptions {
  /** Pesan toast bila server menjawab sukses. */
  success?: string;
  /** Muat ulang data halaman bila server menolak (mis. data sudah berubah di perangkat lain). Galat jaringan tidak memicu. */
  refreshOnError?: boolean;
  /**
   * `false` untuk aksi yang sudah memanggil `revalidatePath`: pohon halaman baru ikut di respons aksi,
   * jadi `router.refresh()` kedua hanya merender ulang. Default `true` (AuthForms dan upload lewat route API).
   */
  refresh?: boolean;
}

/**
 * Runs a server action, then refreshes the page's server data so every number on screen
 * comes from the sheet again rather than from local guesses.
 */
export function useRunner() {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Errors>({});

  const run = useCallback(
    (work: () => Promise<ActionResult>, onOk?: () => void, options?: RunOptions) => {
      // Offline: tidak ada yang boleh diubah. Pemeriksaan ini di satu pintu yang dilewati semua tombol simpan.
      if (isOffline()) {
        setErrors({ form: OFFLINE_MESSAGE });
        toast(OFFLINE_MESSAGE);
        return;
      }
      startTransition(async () => {
        setErrors({});
        let result: ActionResult;
        let offline = false;
        try {
          result = await work();
        } catch {
          offline = true;
          result = { ok: false, errors: { form: "Koneksi terputus. Periksa jaringan lalu coba lagi." } };
        }
        if (result.ok) {
          onOk?.();
          if (options?.success) toast(options.success);
          if (options?.refresh !== false) router.refresh();
        } else {
          setErrors(result.errors);
          if (options?.refreshOnError && !offline) router.refresh();
        }
      });
    },
    [router, toast],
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
