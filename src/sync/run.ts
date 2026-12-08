/**
 * Satu putaran sinkronisasi (dipanggil route `/api/sync`, skrip, atau cron).
 *
 *  - hint : Apps Script memberi tahu baris yang diedit di Sheet -> hanya baris itu dibaca dan digabung (jalur cepat Sheet -> UI).
 *  - push : baris yang diubah aplikasi (pending) dikirim ke Sheet, dalam batch (jalur UI -> Sheet).
 *  - full : rekonsiliasi seluruh tab (jaring pengaman: edit Sheet tanpa hint, mis. skrip/impor).
 *
 * Kunci, jeda, backoff, dan jatah harian dipegang database (`ts_sync_acquire`), jadi berlaku lintas instance Vercel.
 */
import { randomUUID } from "node:crypto";
import { MIRROR_TABS, type MirrorTab } from "../sheets/mirror-map";
import type { SheetsTransport } from "../sheets/transport";
import type { SupabaseTransport } from "../sheets/supabase-transport";
import { MassChangeError, reconcileRows, reconcileTab, SheetSide, type SyncStats } from "./engine";

export type SyncRequest =
  | { kind: "hint"; tab: string; first: number; last: number }
  | { kind: "push" }
  | { kind: "full" }
  /** Hanya menandai "ada edit di Sheet" (mis. baris disisipkan); rekonsiliasi penuh dijalankan cron. */
  | { kind: "ping" };

export type SyncOutcome =
  | { ok: true; skipped: true; reason: string }
  | { ok: true; skipped?: false; kind: SyncRequest["kind"]; stats: SyncStats[] }
  | { ok: false; error: string };

/** Hint yang melebar (mis. tempel ratusan baris) dinaikkan menjadi rekonsiliasi penuh. */
export const MAX_HINT_ROWS = 300;
const PUSH_BATCH = 200;
const MIN_GAP = { hint: 5, push: 60, full: 300, ping: 0 } as const;

const tabByName = (name: string): MirrorTab | undefined => MIRROR_TABS.find((t) => t.tab === name);

function retryAfterSeconds(error: unknown): number {
  const e = error as { code?: number; status?: number; response?: { headers?: Record<string, string> } };
  const status = e?.code ?? e?.status;
  if (status === 429 || status === 503) {
    const header = Number(e?.response?.headers?.["retry-after"]);
    return Number.isFinite(header) && header > 0 ? Math.min(header, 900) : 90;
  }
  return 0;
}

export async function runSync(db: SupabaseTransport, google: SheetsTransport, request: SyncRequest): Promise<SyncOutcome> {
  if (request.kind === "ping") {
    await db.call("ts_sync_hint", {});
    return { ok: true, skipped: true, reason: "ditandai; cron menjalankan rekonsiliasi" };
  }
  let kind: "hint" | "push" | "full" = request.kind;
  if (request.kind === "hint") {
    const tab = tabByName(request.tab);
    if (!tab || tab.mode === "ke-sheet") return { ok: true, skipped: true, reason: "tab tidak dicermin dari Sheet" };
    const count = Math.max(0, request.last - request.first + 1);
    if (!Number.isInteger(request.first) || !Number.isInteger(request.last) || request.first < 1 || count === 0) {
      return { ok: false, error: "rentang baris tidak valid" };
    }
    if (count > MAX_HINT_ROWS) kind = "full";
  }

  const token = randomUUID();
  const lease = await db.call<unknown>("ts_sync_acquire", {
    p_token: token,
    p_kind: kind,
    p_min_gap_seconds: MIN_GAP[kind],
    p_daily_cap: 1500,
  });
  if (!lease) {
    // Edit Sheet yang ditahan tidak boleh hilang: tandai supaya cron menjalankan rekonsiliasi sesudahnya.
    if (kind === "hint") await db.call("ts_sync_hint", {}).catch(() => undefined);
    return { ok: true, skipped: true, reason: "ditahan (kunci/jeda/backoff/jatah harian)" };
  }

  const sheet = new SheetSide(google);
  const stats: SyncStats[] = [];
  try {
    if (kind === "hint" && request.kind === "hint") {
      const tab = tabByName(request.tab)!;
      const rows = Array.from({ length: request.last - request.first + 1 }, (_, i) => request.first + i);
      stats.push(await reconcileRows(db, sheet, tab, rows));
    } else if (kind === "push") {
      const tabs = await db.call<string[]>("ts_pending_tabs", {});
      for (const name of tabs) {
        const tab = tabByName(name);
        if (!tab || tab.mode === "dari-sheet") continue;
        const pending = await db.call<[number][]>("ts_pending", { p_tab: name, p_limit: PUSH_BATCH });
        stats.push(await reconcileRows(db, sheet, tab, pending.map((p) => p[0])));
      }
    } else {
      for (const tab of MIRROR_TABS) {
        stats.push(await reconcileTab(db, sheet, tab, (name) => db.readRange(`'${name}'!A1:AZ`)));
      }
    }
    await db.call("ts_sync_finish", { p_token: token, p_error: null, p_retry_after_seconds: 0 });
    return { ok: true, kind, stats };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Sinkronisasi gagal";
    await db
      .call("ts_sync_finish", {
        p_token: token,
        p_error: error instanceof MassChangeError ? message : message.slice(0, 300),
        p_retry_after_seconds: retryAfterSeconds(error),
      })
      .catch(() => undefined);
    return { ok: false, error: message };
  }
}
