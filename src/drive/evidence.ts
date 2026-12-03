import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { auth, drive as driveApi, type drive_v3 } from "@googleapis/drive";
import {
  evidenceFileExtension,
  evidenceFileName,
  evidenceMimeType,
  isZipOffice,
  matchesEvidenceSignature,
  MAX_EVIDENCE_BYTES,
  validateEvidenceMetadata,
  viewOnlyLink,
  type EvidenceKind,
} from "@/domain/evidence-file";
import { evidenceDriveFolderId } from "@/sheets/config";

export type { EvidenceKind } from "@/domain/evidence-file";

export interface EvidenceUploadMetadata {
  name: string;
  type: string;
  size: number;
}

export interface EvidenceUploadSession {
  sessionUrl: string;
  nonce: string;
  fileName: string;
  mimeType: string;
}

export interface UploadedEvidence {
  fileId: string;
  webViewLink: string;
  reused: boolean;
}

const DRIVE_TIMEOUT_MS = 60_000;
const driveTimeout = { timeout: DRIVE_TIMEOUT_MS };
const HASH_PROPERTY = "tsEvidenceHash";
const NONCE_PROPERTY = "tsUploadNonce";
const TARGET_PROPERTY = "tsUploadTarget";
const PENDING_PROPERTY = "tsUploadPending";
const SAMPLE_BYTES = 1024 * 1024;

export function evidenceUploadStatus(): { ready: boolean; missing: string[] } {
  const required = [
    "GOOGLE_DRIVE_EVIDENCE_FOLDER_ID",
    "GOOGLE_DRIVE_OAUTH_CLIENT_ID",
    "GOOGLE_DRIVE_OAUTH_CLIENT_SECRET",
    "GOOGLE_DRIVE_OAUTH_REFRESH_TOKEN",
  ];
  const missing = required.filter((name) => {
    const value = process.env[name]?.trim();
    return !value || /^(ISI_|your_|change_me|xxx)/i.test(value);
  });
  return { ready: missing.length === 0, missing };
}

let cachedAuth: { key: string; client: InstanceType<typeof auth.OAuth2> } | undefined;

/**
 * Uploads run as the Drive folder's owner (OAuth refresh token), not as the service
 * account: a service account has no storage quota of its own in My Drive, and every
 * file it created would fail with `storageQuotaExceeded`.
 */
function evidenceAuth() {
  const clientId = process.env.GOOGLE_DRIVE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_DRIVE_OAUTH_CLIENT_SECRET?.trim();
  const refreshToken = process.env.GOOGLE_DRIVE_OAUTH_REFRESH_TOKEN?.trim();
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      "Konfigurasi OAuth Google Drive belum lengkap. Isi GOOGLE_DRIVE_OAUTH_CLIENT_ID, GOOGLE_DRIVE_OAUTH_CLIENT_SECRET, dan GOOGLE_DRIVE_OAUTH_REFRESH_TOKEN.",
    );
  }
  const key = `${clientId}\0${clientSecret}\0${refreshToken}`;
  if (cachedAuth?.key !== key) {
    const client = new auth.OAuth2(clientId, clientSecret);
    client.setCredentials({ refresh_token: refreshToken });
    cachedAuth = { key, client };
  }
  return cachedAuth.client;
}

const targetFingerprint = (entryId: string): string =>
  createHash("sha256").update(`entry\0${entryId}`).digest("hex");

const evidenceFingerprint = (entryId: string, fileName: string, md5: string): string =>
  createHash("sha256").update(`${entryId}\0${fileName}\0md5:${md5}`).digest("hex");

async function accessToken(client: ReturnType<typeof evidenceAuth>): Promise<string> {
  try {
    const result = await client.getAccessToken();
    if (!result.token) throw new Error("Google Drive tidak mengembalikan access token.");
    return result.token;
  } catch (error) {
    throw driveFriendlyError(error);
  }
}

/** Starts a resumable upload. The file bytes never pass through Vercel. */
export async function startEvidenceUploadSession(
  file: EvidenceUploadMetadata,
  kind: EvidenceKind,
  entry: { id: string; date: string; name: string; activity: string },
  browserOrigin: string,
): Promise<EvidenceUploadSession> {
  const validationError = validateEvidenceMetadata(file, kind);
  if (validationError) throw new Error(validationError);

  const client = evidenceAuth();
  const token = await accessToken(client);
  const fileName = evidenceFileName(file.name, {
    date: entry.date,
    person: entry.name,
    activity: entry.activity,
  });
  const mimeType = evidenceMimeType(file);
  const nonce = randomBytes(24).toString("base64url");
  const url = new URL("https://www.googleapis.com/upload/drive/v3/files");
  url.searchParams.set("uploadType", "resumable");
  url.searchParams.set("supportsAllDrives", "true");
  url.searchParams.set("fields", "id");

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        // Drive allows the browser's later PUT only from the origin that started the
        // session. Without this the upload works from curl but the browser sees a
        // CORS-level "Failed to fetch".
        Origin: new URL(browserOrigin).origin,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": mimeType,
        "X-Upload-Content-Length": String(file.size),
      },
      body: JSON.stringify({
        name: fileName,
        mimeType,
        parents: [evidenceDriveFolderId()],
        appProperties: {
          [NONCE_PROPERTY]: nonce,
          [TARGET_PROPERTY]: targetFingerprint(entry.id),
          [PENDING_PROPERTY]: "true",
        },
      }),
      signal: AbortSignal.timeout(DRIVE_TIMEOUT_MS),
    });
  } catch (error) {
    throw driveFriendlyError(error);
  }
  if (!response.ok) throw await driveResponseError(response, { opensFolder: true });
  const sessionUrl = response.headers.get("location");
  if (!sessionUrl) throw new Error("Google Drive tidak mengembalikan alamat sesi upload.");
  return { sessionUrl, nonce, fileName, mimeType };
}

/** Verifies and adopts a browser-completed Drive upload before its link reaches the sheet. */
export async function completeEvidenceUpload(
  fileId: string,
  nonce: string,
  kind: EvidenceKind,
  entryId: string,
): Promise<UploadedEvidence> {
  const client = evidenceAuth();
  const drive = driveApi({ version: "v3", auth: client });
  const found = await drive.files.get(
    {
      fileId,
      supportsAllDrives: true,
      fields: "id,name,mimeType,size,md5Checksum,webViewLink,parents,appProperties,createdTime",
    },
    driveTimeout,
  );
  const file = found.data;
  const props = file.appProperties ?? {};
  const size = Number(file.size);

  if (
    !file.id ||
    props[NONCE_PROPERTY] !== nonce ||
    props[TARGET_PROPERTY] !== targetFingerprint(entryId) ||
    props[PENDING_PROPERTY] !== "true" ||
    !file.parents?.includes(evidenceDriveFolderId())
  ) {
    throw new Error("Sesi upload evidence tidak valid atau sudah digunakan.");
  }
  if (!Number.isSafeInteger(size) || size < 1 || size > MAX_EVIDENCE_BYTES) {
    await rejectUploadedFile(drive, fileId, "Ukuran file evidence tidak valid atau melebihi 100 MB.");
  }
  const metadataError = validateEvidenceMetadata(
    { name: file.name ?? "", type: file.mimeType ?? "", size },
    kind,
  );
  if (metadataError) await rejectUploadedFile(drive, fileId, metadataError);
  const checksum = file.md5Checksum;
  if (!checksum) {
    return rejectUploadedFile(drive, fileId, "Google Drive tidak mengembalikan checksum file evidence.");
  }

  const token = await accessToken(client);
  const extension = evidenceFileExtension(file.name ?? "");
  if (!(await driveFileMatchesSignature(fileId, extension, size, token))) {
    await rejectUploadedFile(drive, fileId, "Isi file tidak sesuai dengan format evidence.");
  }

  const fingerprint = evidenceFingerprint(entryId, file.name ?? "", checksum);
  await drive.files.update(
    {
      fileId,
      supportsAllDrives: true,
      requestBody: {
        appProperties: { ...props, [PENDING_PROPERTY]: "false", [HASH_PROPERTY]: fingerprint },
      },
      fields: "id",
    },
    driveTimeout,
  );

  // Independent Drive calls run together. Sharing a file the duplicate check then
  // deletes is harmless, so its failure is reported only when this file is kept.
  const [winner, shareError] = await Promise.all([
    settleDuplicates(drive, fingerprint, fileId),
    shareByLink(drive, fileId),
  ]);
  if (winner && winner.fileId !== fileId) return { ...winner, reused: true };
  if (shareError) {
    console.error(
      `Evidence file ${fileId} tidak bisa dibagikan lewat link; hanya pemilik folder yang bisa membukanya.`,
      shareError,
    );
  }
  return {
    fileId,
    webViewLink: viewOnlyLink(
      file.webViewLink ?? `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`,
    ),
    reused: false,
  };
}

async function driveFileMatchesSignature(
  fileId: string,
  extension: string,
  size: number,
  token: string,
): Promise<boolean> {
  const readRange = async (start: number, end: number) => {
    const url = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`);
    url.searchParams.set("alt", "media");
    url.searchParams.set("supportsAllDrives", "true");
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Range: `bytes=${start}-${end}` },
      signal: AbortSignal.timeout(DRIVE_TIMEOUT_MS),
    });
    if (!response.ok) throw await driveResponseError(response);
    return new Uint8Array(await response.arrayBuffer());
  };

  const head = await readRange(0, Math.min(size, SAMPLE_BYTES) - 1);
  if (!isZipOffice(extension) || size <= SAMPLE_BYTES) {
    return matchesEvidenceSignature(head, extension);
  }
  const tail = await readRange(Math.max(SAMPLE_BYTES, size - SAMPLE_BYTES), size - 1);
  const combined = new Uint8Array(head.length + tail.length);
  combined.set(head);
  combined.set(tail, head.length);
  return matchesEvidenceSignature(combined, extension);
}

async function fingerprintMatches(
  drive: drive_v3.Drive,
  fingerprint: string,
): Promise<{ fileId: string; webViewLink: string }[]> {
  const listed = await drive.files.list(
    {
      q: `appProperties has { key='${HASH_PROPERTY}' and value='${fingerprint}' } and '${evidenceDriveFolderId()}' in parents and trashed = false`,
      fields: "files(id,webViewLink,createdTime)",
      pageSize: 10,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    },
    driveTimeout,
  );
  return (listed.data.files ?? [])
    .filter((f): f is drive_v3.Schema$File & { id: string } => !!f.id)
    .sort((a, b) => (a.createdTime ?? "").localeCompare(b.createdTime ?? "") || a.id.localeCompare(b.id))
    .map((f) => ({
      fileId: f.id,
      webViewLink: viewOnlyLink(
        f.webViewLink ?? `https://drive.google.com/file/d/${encodeURIComponent(f.id)}/view`,
      ),
    }));
}

async function settleDuplicates(
  drive: drive_v3.Drive,
  fingerprint: string,
  ownFileId: string,
): Promise<{ fileId: string; webViewLink: string } | null> {
  try {
    const winner = (await fingerprintMatches(drive, fingerprint))[0];
    if (!winner || winner.fileId === ownFileId) return null;
    await drive.files.delete({ fileId: ownFileId, supportsAllDrives: true }, driveTimeout);
    return winner;
  } catch (error) {
    console.error(`Gagal menyelesaikan duplikat evidence untuk ${ownFileId}; file dipertahankan.`, error);
    return null;
  }
}

async function shareByLink(drive: drive_v3.Drive, fileId: string): Promise<unknown> {
  try {
    await drive.permissions.create({
      fileId,
      supportsAllDrives: true,
      requestBody: { role: "reader", type: "anyone" },
    });
    return null;
  } catch (error) {
    return error;
  }
}

async function rejectUploadedFile(drive: drive_v3.Drive, fileId: string, message: string): Promise<never> {
  try {
    await drive.files.delete({ fileId, supportsAllDrives: true }, driveTimeout);
  } catch (error) {
    console.error(`File evidence ditolak ${fileId} tidak bisa dihapus.`, error);
  }
  throw new Error(message);
}

export async function deleteEvidenceFile(fileId: string): Promise<void> {
  const drive = driveApi({ version: "v3", auth: evidenceAuth() });
  for (let attempt = 0; ; attempt++) {
    try {
      await drive.files.delete({ fileId, supportsAllDrives: true }, driveTimeout);
      return;
    } catch (error) {
      const status = (error as { status?: number; code?: number }).status ?? (error as { code?: number }).code;
      if (status === 404) return;
      if (attempt >= 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

function driveFriendlyError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  if (/invalid_grant/i.test(message)) {
    return new Error(
      "Otorisasi Google Drive sudah tidak berlaku. Admin perlu membuat GOOGLE_DRIVE_OAUTH_REFRESH_TOKEN baru lalu redeploy.",
    );
  }
  if (/storage quota|storageQuotaExceeded/i.test(message)) {
    return new Error("Kuota penyimpanan akun pemilik folder Google Drive tidak mencukupi.");
  }
  if (/timeout|aborted|ECONNRESET/i.test(message)) {
    return new Error("Google Drive tidak merespons sampai batas waktu. Silakan coba lagi.");
  }
  return error instanceof Error ? error : new Error(message);
}

async function driveResponseError(response: Response, context: { opensFolder?: boolean } = {}): Promise<Error> {
  const body = await response.text();
  // The folder exists but the OAuth account cannot reach it (Drive answers 404 for both
  // "missing" and "not shared with you"): usually authorize-drive was run as the wrong account.
  if (
    context.opensFolder &&
    (response.status === 404 ||
    (response.status === 403 && /insufficient(File)?Permissions/i.test(body)))
  ) {
    console.error(`Google Drive ${response.status}: ${body.slice(0, 500)}`);
    return new Error(
      "Akun Google Drive yang diotorisasi tidak punya akses ke folder evidence. Admin perlu menjalankan ulang npm run authorize-drive sebagai pemilik folder, lalu memperbarui GOOGLE_DRIVE_OAUTH_REFRESH_TOKEN dan redeploy.",
    );
  }
  return driveFriendlyError(
    new Error(`Google Drive menolak upload (${response.status}): ${body.slice(0, 500)}`),
  );
}
