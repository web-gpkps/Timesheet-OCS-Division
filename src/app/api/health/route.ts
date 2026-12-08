import { getSupabaseTransport, transportKind } from "@/sheets";
import { evidenceUploadStatus } from "@/drive/evidence";

export const dynamic = "force-dynamic";

// Satu pengecekan database paling sering tiap 30 detik per instance, berapa pun yang memanggil /api/health.
let lastCheck: { at: number; ok: boolean } | null = null;

async function databaseReachable(): Promise<boolean | null> {
  const db = getSupabaseTransport();
  if (!db) return null;
  if (lastCheck && Date.now() - lastCheck.at < 30_000) return lastCheck.ok;
  let ok = false;
  try {
    ok = (await db.call<boolean>("ts_ping", {})) === true;
  } catch {
    ok = false;
  }
  lastCheck = { at: Date.now(), ok };
  return ok;
}

/** Public, and deliberately shows only which backends are configured and reachable — no data, no secrets. */
export async function GET() {
  const database = await databaseReachable();
  return Response.json(
    {
      ok: database !== false,
      transport: transportKind(),
      ...(database === null ? {} : { database }),
      driveUpload: evidenceUploadStatus().ready,
    },
    { status: database === false ? 503 : 200 },
  );
}
