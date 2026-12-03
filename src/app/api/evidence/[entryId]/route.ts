import { revalidatePath } from "next/cache";
import { appendEvidenceLink, findEntry } from "@/data/entries";
import { canEditEntryOf } from "@/domain/access";
import { validateEvidenceMetadata, type EvidenceKind } from "@/domain/evidence-file";
import {
  completeEvidenceUpload,
  deleteEvidenceFile,
  evidenceUploadStatus,
  startEvidenceUploadSession,
} from "@/drive/evidence";
import { completeOfflineUpload, deleteOfflineFile, startOfflineUploadSession } from "@/drive/offline-evidence";
import { getUser } from "@/lib/auth";
import { sameOrigin } from "@/lib/security";
import { isMemoryTransport } from "@/sheets";
import { requireFreshMaster } from "@/sheets/freshness";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ entryId: string }> };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function unavailable(request: Request): Response | null {
  if (!sameOrigin(request)) {
    return Response.json({ error: "Permintaan upload tidak valid." }, { status: 403 });
  }
  // Offline mode uploads to an in-memory stand-in for Drive (src/drive/offline-evidence.ts).
  if (isMemoryTransport()) return null;
  const status = evidenceUploadStatus();
  if (!status.ready) {
    console.error(`Upload evidence belum dikonfigurasi. Kurang: ${status.missing.join(", ")}`);
    return Response.json(
      {
        error:
          "Upload file belum aktif karena koneksi Google Drive belum dikonfigurasi. Gunakan Link evidence untuk sementara dan minta admin melengkapi konfigurasi.",
      },
      { status: 503 },
    );
  }
  return null;
}

async function authorize(context: Context) {
  const user = await getUser();
  if (!user) return { error: Response.json({ error: "Sesi berakhir. Masuk kembali." }, { status: 401 }) };
  const { entryId } = await context.params;
  const entry = await findEntry(entryId);
  if (!entry) return { error: Response.json({ error: "Pekerjaan tidak ditemukan." }, { status: 404 }) };
  if (!canEditEntryOf(user, entry.name)) {
    return { error: Response.json({ error: "Anda tidak boleh menambah bukti pada pekerjaan orang lain." }, { status: 403 }) };
  }
  return { user, entry };
}

const kindOf = (v: unknown): EvidenceKind | null => (v === "photo" || v === "document" ? v : null);

export async function POST(request: Request, context: Context) {
  requireFreshMaster(); // sebelum autentikasi: request ini tidak boleh memakai master basi
  const blocked = unavailable(request);
  if (blocked) return blocked;
  try {
    const auth = await authorize(context);
    if ("error" in auth) return auth.error;
    const body: unknown = await request.json();
    if (!isRecord(body) || !isRecord(body.file) || !kindOf(body.kind)) {
      return Response.json({ error: "Data upload tidak valid." }, { status: 400 });
    }
    const { name, type, size } = body.file;
    if (
      typeof name !== "string" || !name.trim() || name.length > 255 ||
      typeof type !== "string" || type.length > 200 ||
      typeof size !== "number" || !Number.isSafeInteger(size)
    ) {
      return Response.json({ error: "Metadata file tidak valid." }, { status: 400 });
    }
    const kind = kindOf(body.kind)!;
    const invalid = validateEvidenceMetadata({ name, type, size }, kind);
    if (invalid) return Response.json({ error: invalid }, { status: 400 });

    const target = { id: auth.entry.id, date: auth.entry.date, name: auth.entry.name, activity: auth.entry.activity };
    const origin = request.headers.get("origin")!;
    const session = isMemoryTransport()
      ? startOfflineUploadSession({ name, type, size }, kind, target, origin)
      : await startEvidenceUploadSession({ name, type, size }, kind, target, origin);
    return Response.json(session);
  } catch (error) {
    console.error("Evidence: gagal memulai sesi upload", error);
    return failure(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  requireFreshMaster(); // sebelum autentikasi: request ini tidak boleh memakai master basi
  const blocked = unavailable(request);
  if (blocked) return blocked;
  try {
    const auth = await authorize(context);
    if ("error" in auth) return auth.error;
    const body: unknown = await request.json();
    const kind = isRecord(body) ? kindOf(body.kind) : null;
    if (
      !isRecord(body) || !kind ||
      typeof body.fileId !== "string" || !/^[A-Za-z0-9_-]{5,200}$/.test(body.fileId) ||
      typeof body.nonce !== "string" || !/^[A-Za-z0-9_-]{20,100}$/.test(body.nonce)
    ) {
      return Response.json({ error: "Konfirmasi upload tidak valid." }, { status: 400 });
    }

    const offline = isMemoryTransport();
    const uploaded = offline
      ? completeOfflineUpload(body.fileId, body.nonce, kind, auth.entry.id, request.headers.get("origin")!)
      : await completeEvidenceUpload(body.fileId, body.nonce, kind, auth.entry.id);
    const saved = await appendEvidenceLink(auth.user, auth.entry.id, uploaded.webViewLink);
    if (!saved.ok) {
      // The file is in Drive but its link never reached the sheet: remove it rather than
      // leave an orphan nobody can find.
      if (!uploaded.reused) {
        if (offline) deleteOfflineFile(uploaded.fileId);
        else await deleteEvidenceFile(uploaded.fileId).catch((e) =>
          console.error(`Gagal membatalkan file yatim ${uploaded.fileId}`, e),
        );
      }
      return Response.json(
        { error: Object.values(saved.errors)[0] ?? "Gagal menyimpan link evidence." },
        { status: 404 },
      );
    }
    revalidatePath("/");
    revalidatePath("/riwayat");
    return Response.json({ url: saved.value });
  } catch (error) {
    console.error("Evidence: gagal menyelesaikan upload", error);
    return failure(error);
  }
}

function failure(error: unknown): Response {
  const message = error instanceof Error ? error.message : String(error);
  const safe = [
    /^Otorisasi Google Drive/, /^Akun Google Drive yang diotorisasi/, /^Konfigurasi OAuth Google Drive/, /^Kuota penyimpanan/,
    /^Google Drive tidak merespons/, /^Sesi upload evidence/, /^Ukuran file evidence/, /^Isi file tidak sesuai/,
    /^Foto harus/, /^Dokumen harus/, /^Tipe file/,
  ].some((p) => p.test(message));
  return Response.json(
    { error: safe ? message : "Gagal mengunggah evidence. Coba lagi atau hubungi admin." },
    { status: 500 },
  );
}
