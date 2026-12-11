/**
 * Pekerjaan yang dilanjutkan ("Teruskan" pada Tertunda, "Lanjutkan task" pada Selesai) membuka baris baru, jadi satu pekerjaan
 * bisa punya beberapa baris (sesi). Hubungan antarsesi disimpan eksplisit (`continuedFrom` = id sesi sebelumnya), sehingga tetap
 * terbaca walau uraian diubah saat mengakhiri. Fungsi ini menentukan sesi mana yang sudah digantikan lanjutannya pada hari yang sama,
 * agar tampilan dan hitungan harian menghitung satu pekerjaan sebagai satu. Jam kedua sesi tetap dihitung; hanya tampilannya yang menyatu.
 */
export interface SessionLike {
  id: string;
  name: string;
  date: string;
  activity: string;
  description: string;
  startSecs: number | null;
  endSecs: number | null;
  status: string;
  continuedFrom?: string;
}

/** Peta id sesi lama -> id sesi lanjutannya (hari dan pemilik sama). */
export function continuations(entries: readonly SessionLike[]): Map<string, string> {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const out = new Map<string, string>();

  // Tautan eksplisit: berlaku untuk sesi Tertunda maupun Selesai yang sudah berhenti.
  for (const c of entries) {
    const p = c.continuedFrom ? byId.get(c.continuedFrom) : undefined;
    if (!p || p.id === c.id || p.name !== c.name || p.date !== c.date || p.endSecs === null) continue;
    if (!out.has(p.id)) out.set(p.id, c.id);
  }

  // Data lama tanpa tautan: Tertunda yang disusul sesi berurutan dengan kegiatan yang sama dan uraian yang sama persis,
  // atau yang salah satunya memuat yang lain (uraian biasanya hanya dilengkapi saat mengakhiri).
  const linked = new Set(out.values());
  const related = (a: string, b: string): boolean => a === b || (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a)));
  for (const t of entries) {
    if (t.status !== "Tertunda" || t.startSecs === null || t.endSecs === null || out.has(t.id)) continue;
    const next = entries
      .filter(
        (c) =>
          c.id !== t.id && !c.continuedFrom && !linked.has(c.id) && c.name === t.name && c.date === t.date &&
          c.activity === t.activity && related(c.description, t.description) && c.startSecs !== null && c.startSecs >= t.endSecs!,
      )
      .sort((a, b) => Number(b.description === t.description) - Number(a.description === t.description) || a.startSecs! - b.startSecs!)[0];
    if (!next) continue;
    out.set(t.id, next.id);
    linked.add(next.id);
  }
  return out;
}
