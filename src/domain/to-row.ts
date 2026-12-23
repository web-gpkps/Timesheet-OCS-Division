import type { EntryView } from "./types";

/** Catatan asli sesi sebelumnya untuk Remarks; tidak digabung ke isian editor sesi terakhir. */
export type SessionRemark = Pick<EntryView, "id" | "date" | "note" | "source" | "correctionReason" | "updatedAt">;

/** The slice of an entry the browser needs: no row numbers, no server timestamps. */
export function toEntryRow(e: EntryView) {
  return {
    id: e.id,
    date: e.date,
    name: e.name,
    activity: e.activity,
    description: e.description,
    startSecs: e.startSecs,
    endSecs: e.endSecs,
    hours: e.realHours === undefined ? e.hours : e.realHours,
    status: e.status,
    links: e.links,
    note: e.note,
    group: e.group,
    kind: e.kind,
    running: e.running,
    source: e.source,
    correctionReason: e.correctionReason,
    updatedAt: e.updatedAt,
    progress: e.progress,
    previousRemarks: [] as SessionRemark[],
  };
}

/** Update progress semua sesi satu pekerjaan, terlama dulu; yang berasal dari sesi sebelumnya ditandai pemiliknya (`owner`). */
export function chainProgress(e: EntryView, before: readonly EntryView[] | undefined): EntryView["progress"] {
  if (!before || before.length === 0) return e.progress;
  const older = before.flatMap((s) => s.progress.map((u) => ({ ...u, owner: s.id })));
  return [...older, ...e.progress].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

/** Catatan dan alasan koreksi dari sesi-sesi sebelumnya (terlama dulu); sesi tanpa tulisan dilewati. */
export function sessionRemarks(before: readonly EntryView[] | undefined): SessionRemark[] {
  return (before ?? [])
    .filter((s) => s.note || ((s.source === "koreksi" || s.source === "manual") && s.correctionReason))
    .map(({ id, date, note, source, correctionReason, updatedAt }) => ({ id, date, note, source, correctionReason, updatedAt }));
}

/** Satu tulisan sesi sebelumnya yang ikut tampil di daftar Update progress (tanpa persen, tidak bisa diubah dari sesi ini). */
export interface RemarkLine {
  key: string;
  /** Waktu tulisan (format sama dengan update progress); kosong bila data lama tidak mencatatnya. */
  at: string;
  label: string;
  text: string;
}

/** Catatan Tunda/Selesai dan alasan Koreksi/Isi manual tiap sesi sebelumnya, sebagai baris untuk daftar Update progress. */
export function remarkLines(previous: readonly SessionRemark[] | undefined): RemarkLine[] {
  const out: RemarkLine[] = [];
  for (const s of previous ?? []) {
    const at = s.updatedAt || `${s.date} 00:00:00`;
    if (s.note) out.push({ key: `${s.id}:note`, at, label: "Catatan", text: s.note });
    if ((s.source === "koreksi" || s.source === "manual") && s.correctionReason) {
      out.push({ key: `${s.id}:reason`, at, label: s.source === "koreksi" ? "Dikoreksi" : "Diisi manual", text: s.correctionReason });
    }
  }
  return out;
}

const clock = (secs: number): string => `${String(Math.floor(secs / 3600)).padStart(2, "0")}:${String(Math.floor((secs % 3600) / 60)).padStart(2, "0")}`;

/**
 * Satu pekerjaan, satu baris: sesi terakhir membawa rincian jam semua sesinya (`sessions`, dari yang terlama) dan `hours` berisi
 * total lama kerja sesungguhnya (jumlah tiap sesi, jeda antarsesi tidak dihitung). Tanpa sesi sebelumnya, sama dengan `toEntryRow`.
 * `fmt` memformat jam menjadi teks lama (mis. "1 j 5 mnt"); `dateLabel` memformat tanggal sesi bila beda hari dengan baris ini.
 */
export function toMergedRow(
  e: EntryView,
  before: readonly EntryView[] | undefined,
  fmt: (hours: number) => string,
  dateLabel: (date: string) => string,
) {
  const base = toEntryRow(e);
  if (!before || before.length === 0) return base;
  const dur = (s: EntryView): number => (s.realHours === undefined ? s.hours : s.realHours) ?? 0;
  const line = (s: EntryView): string => {
    const range = `${s.startSecs === null ? "—" : clock(s.startSecs)}–${s.endSecs === null ? "berjalan" : clock(s.endSecs)}`;
    return `${s.date === e.date ? "" : `${dateLabel(s.date)} `}${range} · ${s.endSecs === null ? "berjalan" : fmt(dur(s))}`;
  };
  const all = [...before, e];
  const total = all.reduce((sum, s) => sum + dur(s), 0);
  // Progress dan Bukti tersimpan di sesi tempat dikerjakan; baris gabungan harus menampilkan milik semua sesinya.
  const links = [...new Set(all.flatMap((s) => s.links))];
  const previousRemarks = sessionRemarks(before);
  return { ...base, links, progress: chainProgress(e, before), previousRemarks, hours: e.running ? null : total, sessions: all.map(line) };
}
