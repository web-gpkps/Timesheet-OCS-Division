import "server-only";

import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Gambar template perusahaan (logo, latar sampul, penutup) untuk ekspor Word, PDF, dan PowerPoint.
 * Dibaca dari `src/export/assets`; `outputFileTracingIncludes` di next.config.ts menyertakannya saat deploy.
 */
const DIR = path.join(process.cwd(), "src", "export", "assets");
const cache = new Map<string, Buffer>();

export function asset(name: string): Buffer {
  let buf = cache.get(name);
  if (!buf) {
    buf = readFileSync(path.join(DIR, name));
    cache.set(name, buf);
  }
  return buf;
}

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg" };
const mimeOf = (name: string): string => MIME[name.split(".").pop() ?? ""] ?? "application/octet-stream";

/** `data:image/png;base64,...` untuk <img> pada halaman cetak. */
export const assetDataUri = (name: string): string => `data:${mimeOf(name)};base64,${asset(name).toString("base64")}`;

/** `image/png;base64,...` (tanpa awalan "data:") sesuai bentuk yang diminta pptxgenjs. */
export const assetPptx = (name: string): string => `${mimeOf(name)};base64,${asset(name).toString("base64")}`;
