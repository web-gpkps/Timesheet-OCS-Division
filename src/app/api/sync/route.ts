import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getSupabaseTransport } from "@/sheets";
import { googleCredentials } from "@/sheets/config";
import { GoogleSheetsTransport } from "@/sheets/google-transport";
import { runSync, type SyncRequest } from "@/sync/run";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Titik masuk sinkronisasi Sheet <-> Supabase. Dua rahasia dengan daya berbeda (seperti Garuda Tracker):
 *  - SYNC_PING_SECRET: dipasang di Apps Script (bisa terlihat editor Sheet). Hanya boleh `hint` (baca baris yang
 *    disebut, gabungkan). Tidak bisa memicu rekonsiliasi penuh.
 *  - SYNC_SECRET: untuk cron database/operator. Boleh semua jenis.
 * Tanpa rahasia terpasang, rute menjawab 503; salah bearer 401. Perbandingan tanpa kebocoran waktu.
 */
const digest = (value: string): Buffer => createHash("sha256").update(value).digest();

function matches(header: string | null, secret: string | undefined): boolean {
  if (!header || !secret || secret.length < 24) return false;
  const supplied = header.startsWith("Bearer ") ? header.slice(7) : "";
  return timingSafeEqual(digest(supplied), digest(secret));
}

function parse(body: unknown): SyncRequest | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (b.kind === "push" || b.kind === "full" || b.kind === "ping") return { kind: b.kind };
  if (b.kind === "hint" && typeof b.tab === "string" && b.tab.length <= 60) {
    const first = Number(b.first);
    const last = Number(b.last ?? b.first);
    if (Number.isInteger(first) && Number.isInteger(last) && first >= 1 && last >= first && last <= 20000) {
      return { kind: "hint", tab: b.tab, first, last };
    }
  }
  return null;
}

export async function POST(request: Request): Promise<Response> {
  const full = process.env.SYNC_SECRET;
  const ping = process.env.SYNC_PING_SECRET;
  if (!full && !ping) return NextResponse.json({ error: "Sinkronisasi belum dikonfigurasi." }, { status: 503 });

  const auth = request.headers.get("authorization");
  const isFull = matches(auth, full);
  const isPing = !isFull && matches(auth, ping);
  if (!isFull && !isPing) return NextResponse.json({ error: "Tidak diizinkan." }, { status: 401 });

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 2_000) return NextResponse.json({ error: "Permintaan terlalu besar." }, { status: 413 });
  const text = await request.text();
  if (text.length > 2_000) return NextResponse.json({ error: "Permintaan terlalu besar." }, { status: 413 });

  let body: unknown = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    return NextResponse.json({ error: "JSON tidak valid." }, { status: 400 });
  }
  const parsed = parse(body);
  if (!parsed) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 400 });
  if (isPing && parsed.kind !== "hint" && parsed.kind !== "ping") return NextResponse.json({ error: "Tidak diizinkan." }, { status: 403 });

  const db = getSupabaseTransport();
  if (!db) return NextResponse.json({ error: "Penyimpanan Supabase tidak aktif." }, { status: 503 });

  const outcome = await runSync(db, new GoogleSheetsTransport(googleCredentials()), parsed);
  // Detail galat internal tidak dikembalikan ke pemanggil; lengkapnya ada di sync_state.last_error.
  if (!outcome.ok) {
    console.error("Sinkronisasi gagal:", outcome.error);
    return NextResponse.json({ ok: false, error: "Sinkronisasi gagal; lihat sync_state.last_error." }, { status: 500 });
  }
  return NextResponse.json(outcome);
}
