import "server-only";

import { randomBytes } from "node:crypto";
import {
  evidenceFileExtension,
  evidenceFileName,
  evidenceMimeType,
  matchesEvidenceSignature,
  validateEvidenceMetadata,
  type EvidenceKind,
} from "@/domain/evidence-file";
import type { EvidenceUploadMetadata, EvidenceUploadSession, UploadedEvidence } from "./evidence";

/**
 * Stand-in for Google Drive in offline mode (SHEETS_TRANSPORT=memory): the same three-step
 * flow (open session → browser PUTs chunks → server verifies), but the bytes stay in this
 * process. Nothing reaches the real Drive, and everything is gone on restart, like the
 * offline sheet itself.
 */
interface StoredFile {
  id: string;
  nonce: string;
  entryId: string;
  kind: EvidenceKind;
  name: string;
  mimeType: string;
  size: number;
  received: number;
  chunks: Buffer[];
  done: boolean;
  claimed: boolean;
}

const store = globalThis as typeof globalThis & { __tsOfflineDrive?: Map<string, StoredFile> };
const files = (): Map<string, StoredFile> => (store.__tsOfflineDrive ??= new Map());

export const OFFLINE_DRIVE_PATH = "/api/offline-drive";

export function startOfflineUploadSession(
  file: EvidenceUploadMetadata,
  kind: EvidenceKind,
  entry: { id: string; date: string; name: string; activity: string },
  origin: string,
): EvidenceUploadSession {
  const invalid = validateEvidenceMetadata(file, kind);
  if (invalid) throw new Error(invalid);
  const id = randomBytes(16).toString("base64url");
  const nonce = randomBytes(24).toString("base64url");
  const fileName = evidenceFileName(file.name, { date: entry.date, person: entry.name, activity: entry.activity });
  const mimeType = evidenceMimeType(file);
  files().set(id, {
    id, nonce, entryId: entry.id, kind, name: fileName, mimeType, size: file.size,
    received: 0, chunks: [], done: false, claimed: false,
  });
  return { sessionUrl: `${new URL(origin).origin}${OFFLINE_DRIVE_PATH}/${id}`, nonce, fileName, mimeType };
}

/** Answers a chunk PUT the way Drive's resumable endpoint does: 308 until complete, then 200 {id}. */
export async function receiveOfflineChunk(id: string, request: Request): Promise<Response> {
  const file = files().get(id);
  if (!file || file.done) return new Response(null, { status: 404 });
  const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(request.headers.get("content-range") ?? "");
  if (!range) return new Response("Content-Range tidak valid", { status: 400 });
  const [start, end, total] = range.slice(1).map(Number) as [number, number, number];
  if (total !== file.size || start !== file.received || end < start || end >= total) {
    return new Response("Rentang chunk tidak cocok", { status: 400 });
  }
  const body = Buffer.from(await request.arrayBuffer());
  if (body.length !== end - start + 1) return new Response("Panjang chunk tidak cocok", { status: 400 });
  file.chunks.push(body);
  file.received += body.length;
  if (file.received < file.size) {
    return new Response(null, { status: 308, headers: { Range: `bytes=0-${file.received - 1}` } });
  }
  file.done = true;
  return Response.json({ id });
}

export function completeOfflineUpload(
  fileId: string,
  nonce: string,
  kind: EvidenceKind,
  entryId: string,
  origin: string,
): UploadedEvidence {
  const file = files().get(fileId);
  if (!file || !file.done || file.claimed || file.nonce !== nonce || file.entryId !== entryId || file.kind !== kind) {
    throw new Error("Sesi upload evidence tidak valid atau sudah digunakan.");
  }
  const bytes = Buffer.concat(file.chunks);
  if (!matchesEvidenceSignature(new Uint8Array(bytes), evidenceFileExtension(file.name))) {
    files().delete(fileId);
    throw new Error("Isi file tidak sesuai dengan format evidence.");
  }
  file.chunks = [bytes];
  file.claimed = true;
  return { fileId, webViewLink: `${new URL(origin).origin}${OFFLINE_DRIVE_PATH}/${fileId}`, reused: false };
}

export function deleteOfflineFile(fileId: string): void {
  files().delete(fileId);
}

export function serveOfflineFile(id: string): Response {
  const file = files().get(id);
  if (!file?.claimed) return new Response("File tidak ditemukan (mode offline: hilang setelah restart).", { status: 404 });
  return new Response(new Uint8Array(file.chunks[0]!), {
    headers: {
      "Content-Type": file.mimeType,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
