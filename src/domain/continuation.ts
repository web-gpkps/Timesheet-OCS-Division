/**
 * Pekerjaan yang dilanjutkan ("Teruskan" pada Tertunda, "Lanjutkan task" pada Selesai, atau Mulai dari rencana lanjutan) membuka
 * baris baru, jadi satu pekerjaan bisa punya beberapa baris (sesi). Hubungan antarsesi disimpan eksplisit (`continuedFrom` = id sesi
 * sebelumnya), sehingga tetap terbaca walau uraian diubah saat mengakhiri, dan bisa melintasi hari.
 *
 * Sesi yang sudah punya lanjutan disebut "digantikan": ia tidak dihitung lagi sebagai pekerjaan sendiri (tidak sebagai Tertunda,
 * tidak sebagai output Selesai ganda), sedangkan jamnya tetap dihitung. Hanya sesi terakhir yang menentukan status pekerjaan.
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

/** Peta id sesi lama -> id sesi lanjutannya (pemilik sama). */
export function continuations(entries: readonly SessionLike[]): Map<string, string> {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const out = new Map<string, string>();

  // Tautan eksplisit: sesi Tertunda maupun Selesai yang sudah berhenti.
  for (const c of entries) {
    const p = c.continuedFrom ? byId.get(c.continuedFrom) : undefined;
    if (!p || p.id === c.id || p.name !== c.name || p.endSecs === null) continue;
    if (!out.has(p.id)) out.set(p.id, c.id);
  }

  // Data lama tanpa tautan: sesi Tertunda yang disusul sesi lain milik orang yang sama dengan kegiatan sama dan uraian yang sama
  // persis (boleh lain hari), atau pada hari yang sama bila salah satu uraian memuat yang lain (uraian biasanya hanya dilengkapi saat mengakhiri).
  const linked = new Set(out.values());
  const related = (a: string, b: string): boolean => a === b || (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a)));
  const after = (c: SessionLike, t: SessionLike): boolean =>
    c.startSecs !== null && (c.date > t.date || (c.date === t.date && c.startSecs >= t.endSecs!));
  const order = (a: SessionLike, b: SessionLike): number => a.date.localeCompare(b.date) || a.startSecs! - b.startSecs!;
  for (const t of entries) {
    if (t.status !== "Tertunda" || t.startSecs === null || t.endSecs === null || out.has(t.id)) continue;
    const next = entries
      .filter(
        (c) =>
          c.id !== t.id && !c.continuedFrom && !linked.has(c.id) && c.name === t.name && c.activity === t.activity && after(c, t) &&
          (c.description === t.description || (c.date === t.date && related(c.description, t.description))),
      )
      .sort((a, b) => Number(b.description === t.description) - Number(a.description === t.description) || order(a, b))[0];
    if (!next) continue;
    out.set(t.id, next.id);
    linked.add(next.id);
  }
  return out;
}

/** Semua sesi satu pekerjaan (sebelum dan sesudah sesi ini, lewat Teruskan/Lanjutkan task), termasuk sesi `id` sendiri. */
export function chainIds(entries: readonly SessionLike[], id: string): string[] {
  const adjacent = new Map<string, string[]>();
  const link = (a: string, b: string): void => { adjacent.set(a, [...(adjacent.get(a) ?? []), b]); };
  for (const [parent, child] of continuations(entries)) { link(parent, child); link(child, parent); }
  const seen = new Set<string>([id]);
  const queue = [id];
  for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
    for (const next of adjacent.get(at) ?? []) if (!seen.has(next)) { seen.add(next); queue.push(next); }
  }
  return [...seen];
}

/**
 * Rantai sesi: id sesi TERAKHIR -> sesi-sesi sebelumnya (dari yang terlama). Sesi yang digantikan tidak punya entri sendiri.
 * Dipakai untuk menampilkan satu pekerjaan sebagai satu baris dengan rincian jam tiap sesi.
 */
export function sessionChains<T extends SessionLike>(entries: readonly T[]): { superseded: Set<string>; before: Map<string, T[]> } {
  const next = continuations(entries);
  const parentOf = new Map<string, string>();
  for (const [p, c] of next) parentOf.set(c, p);
  const byId = new Map(entries.map((e) => [e.id, e]));
  const before = new Map<string, T[]>();
  for (const e of entries) {
    if (next.has(e.id)) continue; // bukan sesi terakhir
    const chain: T[] = [];
    const seen = new Set<string>([e.id]);
    for (let p = parentOf.get(e.id); p && !seen.has(p); p = parentOf.get(p)) {
      seen.add(p);
      const found = byId.get(p);
      if (found) chain.unshift(found);
    }
    if (chain.length > 0) before.set(e.id, chain);
  }
  return { superseded: new Set(next.keys()), before };
}
