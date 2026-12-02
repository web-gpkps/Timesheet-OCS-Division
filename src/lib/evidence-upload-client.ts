import {
  matchesEvidenceFileSignature,
  validateEvidenceMetadata,
  type EvidenceKind,
} from "@/domain/evidence-file";

const CHUNK_BYTES = 8 * 1024 * 1024; // a multiple of 256 KiB, as Drive requires
const MAX_ATTEMPTS = 3;

interface SessionResponse {
  sessionUrl?: string;
  nonce?: string;
  error?: string;
}
interface CompletedResponse {
  url?: string;
  error?: string;
}

async function readJson<T>(response: Response): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch {
    return {} as T;
  }
}

/**
 * Three steps, so Vercel only ever sees small JSON requests:
 *  1. POST  → the server opens a Drive resumable-upload session as the folder owner.
 *  2. PUT   → this browser sends the file to Drive directly, in chunks, with retries.
 *  3. PATCH → the server checks the file Drive now holds, shares it, and writes the
 *             link into the sheet.
 */
export async function uploadEvidence(options: {
  endpoint: string;
  file: File;
  kind: EvidenceKind;
  onProgress?: (percent: number) => void;
}): Promise<{ url: string }> {
  const { endpoint, file, kind, onProgress } = options;
  const invalid = validateEvidenceMetadata(file, kind);
  if (invalid) throw new Error(invalid);
  if (!(await matchesEvidenceFileSignature(file))) {
    throw new Error("Isi file tidak sesuai dengan format yang dipilih.");
  }

  let start: Response;
  try {
    start = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, file: { name: file.name, type: file.type, size: file.size } }),
    });
  } catch {
    throw new Error("Tidak dapat menghubungi server untuk memulai upload.");
  }
  const session = await readJson<SessionResponse>(start);
  if (!start.ok || !session.sessionUrl || !session.nonce) {
    throw new Error(session.error || "Gagal memulai upload.");
  }

  const fileId = await putToDrive(session.sessionUrl, file, onProgress);

  let done: Response;
  try {
    done = await fetch(endpoint, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileId, nonce: session.nonce, kind, originalName: file.name }),
    });
  } catch {
    throw new Error(
      "File sudah terkirim ke Google Drive, tetapi server belum bisa menyimpan link-nya. Coba lagi setelah koneksi stabil.",
    );
  }
  const completed = await readJson<CompletedResponse>(done);
  if (!done.ok || !completed.url) throw new Error(completed.error || "Gagal menyimpan link evidence.");
  onProgress?.(100);
  return { url: completed.url };
}

async function putToDrive(
  sessionUrl: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<string> {
  let offset = 0;
  while (offset < file.size) {
    const endExclusive = Math.min(offset + CHUNK_BYTES, file.size);
    const response = await putChunk(sessionUrl, file.slice(offset, endExclusive), offset, endExclusive - 1, file.size);
    if (response.status === 200 || response.status === 201) {
      const body = (await response.json().catch(() => ({}))) as { id?: string };
      if (!body.id) throw new Error("Google Drive tidak mengembalikan ID file.");
      onProgress?.(99);
      return body.id;
    }
    if (response.status !== 308) throw await driveError(response);
    const accepted = /bytes=0-(\d+)/i.exec(response.headers.get("range") ?? "");
    offset = accepted ? Math.max(endExclusive, Number(accepted[1]) + 1) : endExclusive;
    onProgress?.(Math.min(98, Math.round((offset / file.size) * 100)));
  }
  throw new Error("Google Drive belum menyelesaikan upload.");
}

async function putChunk(
  sessionUrl: string,
  chunk: Blob,
  start: number,
  end: number,
  total: number,
): Promise<Response> {
  let last: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(sessionUrl, {
        method: "PUT",
        headers: { "Content-Range": `bytes ${start}-${end}/${total}` },
        body: chunk,
      });
      if (response.status < 500 || attempt === MAX_ATTEMPTS) return response;
      last = new Error(`Google Drive sementara bermasalah (${response.status}).`);
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
  }
  throw new Error("Browser tidak dapat mengirim file ke Google Drive. Muat ulang halaman lalu coba lagi.", {
    cause: last,
  });
}

async function driveError(response: Response): Promise<Error> {
  if (response.status === 404 || response.status === 410) {
    return new Error("Sesi upload sudah berakhir. Pilih file dan coba lagi.");
  }
  const body = await response.text().catch(() => "");
  return new Error(
    body && body.length < 300
      ? `Google Drive menolak upload (${response.status}): ${body}`
      : `Google Drive menolak upload (${response.status}).`,
  );
}
