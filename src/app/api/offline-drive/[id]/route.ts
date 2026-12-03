import { receiveOfflineChunk, serveOfflineFile } from "@/drive/offline-evidence";
import { getUser } from "@/lib/auth";
import { sameOrigin } from "@/lib/security";
import { isMemoryTransport } from "@/sheets";
import { requireFreshMaster } from "@/sheets/freshness";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** Offline-mode stand-in for Drive (see src/drive/offline-evidence.ts). Absent unless SHEETS_TRANSPORT=memory. */
async function gate(): Promise<Response | null> {
  if (!isMemoryTransport()) return new Response(null, { status: 404 });
  if (!(await getUser())) return Response.json({ error: "Sesi berakhir. Masuk kembali." }, { status: 401 });
  return null;
}

export async function PUT(request: Request, context: Context) {
  requireFreshMaster(); // sebelum autentikasi: request ini tidak boleh memakai master basi
  const blocked = await gate();
  if (blocked) return blocked;
  if (!sameOrigin(request)) return Response.json({ error: "Permintaan upload tidak valid." }, { status: 403 });
  return receiveOfflineChunk((await context.params).id, request);
}

export async function GET(_request: Request, context: Context) {
  const blocked = await gate();
  if (blocked) return blocked;
  return serveOfflineFile((await context.params).id);
}
