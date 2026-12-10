/**
 * Mengambil file dari peristiwa Ctrl+V (salinan dari File Explorer, tangkapan layar, gambar dari halaman web).
 *
 * - `clipboardData.files` kadang kosong padahal papan klip memuat file; daftar `items` dicek juga.
 * - Bila fokus ada di kolom teks DAN papan klip memuat teks (mis. salin sel Excel yang ikut membawa gambar),
 *   itu tempelan teks biasa: dikembalikan null supaya teksnya tetap masuk kolom.
 */
export function pastedFile(e: ClipboardEvent): File | null {
  const data = e.clipboardData;
  if (!data) return null;
  let file: File | null = data.files?.[0] ?? null;
  if (!file) {
    for (const item of Array.from(data.items ?? [])) {
      if (item.kind !== "file") continue;
      const got = item.getAsFile();
      if (got) { file = got; break; }
    }
  }
  if (!file) return null;
  const target = e.target as HTMLElement | null;
  const typing =
    !!target &&
    (target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLInputElement && !["range", "checkbox", "radio", "file", "button"].includes(target.type)) ||
      target.isContentEditable);
  if (typing && data.getData("text/plain").trim() !== "") return null;
  return file;
}
