export type EvidenceKind = "photo" | "document";

/** File bytes go straight from the browser to Drive, so Vercel's 4.5 MB body limit never applies. */
export const MAX_EVIDENCE_BYTES = 100 * 1024 * 1024;
export const EVIDENCE_FILE_TOO_LARGE_MESSAGE =
  "Ukuran file terlalu besar untuk diunggah. Maksimal 100 MB.";

const PHOTO_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "heic", "heif"]);
const DOCUMENT_EXTENSIONS = new Set([
  "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
]);

const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

/** Jenis evidence dari file yang dipilih: foto bila lolos pemeriksaan foto, selain itu dokumen. */
export function evidenceKindOf(file: { name: string; type: string; size: number }): EvidenceKind {
  return validateEvidenceMetadata(file, "photo") === null ? "photo" : "document";
}

export const PHOTO_ACCEPT = ".jpg,.jpeg,.png,.webp,.heic,.heif";
export const DOCUMENT_ACCEPT = ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx";

export function evidenceFileExtension(fileName: string): string {
  const lastDot = fileName.lastIndexOf(".");
  return lastDot < 0 ? "" : fileName.slice(lastDot + 1).trim().toLowerCase();
}

export function evidenceMimeType(file: { name: string; type: string }): string {
  const supplied = file.type.trim().toLowerCase();
  if (supplied && supplied !== "application/octet-stream") return supplied;
  return MIME_BY_EXTENSION[evidenceFileExtension(file.name)] ?? "application/octet-stream";
}

export function validateEvidenceMetadata(
  file: { name: string; type: string; size: number },
  kind: EvidenceKind,
): string | null {
  if (file.size === 0) return "File evidence kosong.";
  if (file.size > MAX_EVIDENCE_BYTES) return EVIDENCE_FILE_TOO_LARGE_MESSAGE;
  const extension = evidenceFileExtension(file.name);
  const allowed = kind === "photo" ? PHOTO_EXTENSIONS : DOCUMENT_EXTENSIONS;
  if (!allowed.has(extension)) {
    return kind === "photo"
      ? "Foto harus berformat JPG, PNG, WEBP, HEIC, atau HEIF."
      : "Dokumen harus berformat PDF, Word, Excel, atau PowerPoint.";
  }
  // The browser's MIME type is advisory; a mismatch with the extension is only
  // refused when it is a *different known family* (e.g. a .pdf sent as image/png).
  const supplied = file.type.trim().toLowerCase();
  const expected = MIME_BY_EXTENSION[extension];
  if (supplied && supplied !== "application/octet-stream" && expected && supplied !== expected) {
    const sameFamily =
      (kind === "photo" && supplied.startsWith("image/")) ||
      (kind === "document" && !supplied.startsWith("image/") && !supplied.startsWith("text/"));
    if (!sameFamily) return "Tipe file tidak sesuai dengan ekstensinya.";
  }
  return null;
}

/** Reads at most 2 MB: format headers plus a zip central-directory tail for Office files. */
export async function matchesEvidenceFileSignature(file: File): Promise<boolean> {
  const extension = evidenceFileExtension(file.name);
  const sample = 1024 * 1024;
  const head = new Uint8Array(await file.slice(0, sample).arrayBuffer());
  if (!isZipOffice(extension) || file.size <= sample) {
    return matchesEvidenceSignature(head, extension);
  }
  const tail = new Uint8Array(await file.slice(Math.max(sample, file.size - sample)).arrayBuffer());
  const combined = new Uint8Array(head.length + tail.length);
  combined.set(head);
  combined.set(tail, head.length);
  return matchesEvidenceSignature(combined, extension);
}

/** Office Open XML files are zips whose identifying entry names can sit at the far end. */
export const isZipOffice = (ext: string): boolean =>
  ext === "docx" || ext === "xlsx" || ext === "pptx";

/** Header checks stop renamed HTML/scripts. They are not a malware scanner. */
export function matchesEvidenceSignature(bytes: Uint8Array, extension: string): boolean {
  const starts = (...prefix: number[]) => prefix.every((value, i) => bytes[i] === value);
  const ascii = (start: number, end: number) =>
    String.fromCharCode(...bytes.subarray(start, end));
  const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const;
  const officeZip = (marker: string) => {
    if (!starts(0x50, 0x4b, 0x03, 0x04)) return false;
    const text = new TextDecoder("latin1").decode(bytes);
    return text.includes("[Content_Types].xml") && text.includes(marker);
  };
  switch (extension) {
    case "jpg": case "jpeg": return starts(0xff, 0xd8, 0xff);
    case "png": return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case "webp": return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
    case "pdf": return ascii(0, 5) === "%PDF-";
    case "doc": case "xls": case "ppt": return starts(...OLE);
    case "docx": return officeZip("word/");
    case "xlsx": return officeZip("xl/");
    case "pptx": return officeZip("ppt/");
    case "heic": case "heif":
      return ascii(4, 8) === "ftyp" && /^(heic|heix|hevc|hevx|mif1|msf1)$/.test(ascii(8, 12));
    default: return false;
  }
}

/** Only http(s) links are ever stored or rendered as links. */
export function safeUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Longest link the sheet cell keeps whole; longer ones are refused, never cut. */
export const MAX_LINK_LENGTH = 2000;
/** Links one entry may hold. With MAX_LINK_LENGTH this keeps column I under MAX_LINK_CELL. */
export const MAX_LINKS_PER_ENTRY = 20;
/** A Sheets cell takes at most 50,000 characters; past that every later write to the row fails. */
export const MAX_LINK_CELL = 45_000;

export type LinkCheck = { ok: true; value: string } | { ok: false; error: string };

/**
 * Entry point for a link typed or pasted by a person (field `link`). The length is measured on
 * the normalised URL, which is what gets stored: percent-encoding can make it several times
 * longer than what was typed.
 */
export function checkEvidenceLink(raw: string): LinkCheck {
  const link = safeUrl(raw.trim());
  if (!link) return { ok: false, error: "Link harus berupa URL http atau https yang valid." };
  if (link.length > MAX_LINK_LENGTH) {
    return { ok: false, error: `Link terlalu panjang (maksimal ${MAX_LINK_LENGTH} karakter setelah huruf khusus dan spasi dikodekan). Pendekkan link atau pakai link Drive.` };
  }
  return { ok: true, value: link };
}

/** Why one more link does not fit an entry's evidence cell, or null when it fits (or is already there). */
export function linkCellError(existing: readonly string[], link: string): string | null {
  if (existing.includes(link)) return null;
  if (existing.length >= MAX_LINKS_PER_ENTRY) {
    return `Satu pekerjaan paling banyak punya ${MAX_LINKS_PER_ENTRY} bukti.`;
  }
  if ([...existing, link].join("\n").length > MAX_LINK_CELL) {
    return "Kolom bukti pekerjaan ini sudah penuh. Minta Admin merapikan link lama di Sheet.";
  }
  return null;
}

/** A Drive link that opens read-only, never the editor. */
export function viewOnlyLink(link: string): string {
  return link.replace(/\/edit(\?[^#]*)?(#.*)?$/, "/view");
}

export function splitLinks(cell: string): string[] {
  return cell
    .split(/\r?\n/)
    .map((line) => safeUrl(line))
    .filter((u): u is string => u !== null);
}

/** Drive-safe file name: `2027-01-04_Melisa-Zahara_Monitoring-ONECLICK_laporan.pdf`. */
export function evidenceFileName(
  original: string,
  parts: { date: string; person: string; activity: string },
): string {
  const clean = (text: string, max: number) =>
    text
      .normalize("NFKD")
      .replace(/[^\w\s.-]/g, "")
      .replace(/\.{2,}/g, ".")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, max);
  const ext = evidenceFileExtension(original);
  const base = original.slice(0, original.length - (ext ? ext.length + 1 : 0));
  return `${parts.date}_${clean(parts.person, 30)}_${clean(parts.activity, 40)}_${clean(base, 60) || "file"}${ext ? `.${ext}` : ""}`;
}
