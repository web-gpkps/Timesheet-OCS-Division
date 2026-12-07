import "server-only";

import { isOpen, type Agenda } from "@/domain/jadwal";
import { safeUrl } from "@/domain/evidence-file";
import type { Entry, EntryView, Todo } from "@/domain/types";
import { MONTHS_SHORT_ID, formatDateShort, formatHms } from "@/lib/time";
import type { ReportTable } from "./model";

/**
 * Lampiran laporan: rincian apa saja yang dikerjakan.
 *  A. Rencana Kerja Diluar Agenda (To Do + pekerjaan di luar rencana yang dimulai langsung).
 *  B. Agenda dari tab Jadwal yang jatuh di periode laporan.
 * Kolom meniru tab Kegiatan dan Jadwal di Database.
 */

const h = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("id-ID");
const seconds = (e: Pick<Entry, "startSecs" | "endSecs">): number | null =>
  e.startSecs !== null && e.endSecs !== null ? ((((e.endSecs - e.startSecs) % 86_400) + 86_400) % 86_400) : null;

const linkLabels = (urls: string[]): string => urls.map((_, i) => `Bukti ${i + 1}`).join(", ");

export interface PlanItem {
  date: string;
  name: string;
  activity: string;
  description: string;
  status: string;
  /** Detik tepat; null bila belum dimulai atau masih berjalan. */
  secs: number | null;
  hours: number | null;
  note: string;
  links: string[];
}

/** Semua pekerjaan di luar agenda untuk satu rentang tanggal (To Do yang tidak dibatalkan + isian langsung di kelompok 9). */
export function planItems(entries: readonly EntryView[], todos: readonly Todo[], from: string, to: string): PlanItem[] {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const used = new Set<string>();
  const out: PlanItem[] = [];
  const inRange = (d: string): boolean => d >= from && d <= to;

  for (const t of todos) {
    if (t.status === "Batal") continue;
    const e = t.entryId ? byId.get(t.entryId) : undefined;
    const date = e?.date ?? t.date;
    if (!inRange(date)) continue;
    if (e) used.add(e.id);
    out.push({
      date,
      name: t.name,
      activity: t.activity,
      description: t.description,
      status: e ? (e.running ? "Proses" : e.status) : "Belum dimulai",
      secs: e ? seconds(e) : null,
      hours: e?.hours ?? null,
      note: e?.note ?? "",
      links: e?.links ?? [],
    });
  }
  for (const e of entries) {
    if (used.has(e.id) || e.kind !== "Di luar rencana" || !inRange(e.date)) continue;
    out.push({
      date: e.date,
      name: e.name,
      activity: e.activity,
      description: e.description,
      status: e.running ? "Proses" : e.status,
      secs: seconds(e),
      hours: e.hours,
      note: e.note,
      links: e.links,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

export function lampiranA(items: readonly PlanItem[], label: string): ReportTable {
  const rows = items.map((p) => [
    formatDateShort(p.date),
    p.name,
    p.activity,
    p.description || "—",
    p.hours === null ? "—" : h(p.hours),
    p.secs === null ? "—" : formatHms(p.secs / 3600),
    p.status,
    p.note || "—",
    p.links.length ? linkLabels(p.links) : "—",
  ]);
  return {
    title: `Lampiran A. Rencana Kerja Diluar Agenda, ${label}`,
    note: items.length ? `${items.length} pekerjaan. Tautan bukti dapat diklik.` : undefined,
    head: ["Tanggal", "PIC", "Kegiatan", "Uraian pekerjaan", "Durasi (desimal)", "Durasi (j:m:d)", "Status", "Catatan / kendala", "Bukti"],
    align: ["l", "l", "l", "l", "r", "r", "l", "l", "l"],
    rows: rows.length ? rows : [["Tidak ada pekerjaan di luar agenda pada periode ini.", "", "", "", "", "", "", "", ""]],
    weights: [1.5, 1.6, 2, 3.4, 1.2, 1.4, 1.3, 2, 1.4],
    hrefs: items.map((p) => [undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, p.links.length ? p.links : undefined]),
    perSlide: 6,
    textLimit: 150,
  };
}

const terlambat = (a: Agenda, today: string): boolean => isOpen(a) && a.due < today;

/** Agenda yang tenggat atau periodenya bersinggungan dengan [from, to], atau selesai di dalamnya. Batal tidak ditampilkan. */
export function agendaInRange(agenda: readonly Agenda[], from: string, to: string): Agenda[] {
  return agenda
    .filter((a) => a.status !== "Batal" && ((a.start <= to && a.due >= from) || (a.doneDate !== "" && a.doneDate >= from && a.doneDate <= to)))
    .sort((a, b) => a.due.localeCompare(b.due) || a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
}

export function lampiranB(list: readonly Agenda[], entries: readonly EntryView[], today: string, label: string): ReportTable {
  // Bukti yang diunggah pada pekerjaan dengan judul yang sama dengan agenda ikut ditampilkan.
  const evidenceByTitle = new Map<string, string[]>();
  for (const e of entries) {
    if (!e.links.length) continue;
    const key = e.description.trim().toLowerCase();
    evidenceByTitle.set(key, [...(evidenceByTitle.get(key) ?? []), ...e.links]);
  }
  const linksOf = (a: Agenda): string[] => {
    const own = a.link
      .split(/\s+/)
      .map((l) => safeUrl(l))
      .filter((u): u is string => u !== null);
    const all = [...own, ...(evidenceByTitle.get(a.title.trim().toLowerCase()) ?? [])];
    return [...new Set(all)];
  };
  const rows = list.map((a) => {
    const links = linksOf(a);
    return [
      a.start < a.due ? `${formatDateShort(a.start)} – ${formatDateShort(a.due)}` : formatDateShort(a.due),
      a.code || "—",
      a.title,
      [a.bab, a.sub].filter(Boolean).join(" / ") || "—",
      a.output || "—",
      a.pic || "—",
      terlambat(a, today) ? `${a.status} (terlambat)` : a.status,
      a.doneDate ? formatDateShort(a.doneDate) : "—",
      a.note || "—",
      links.length ? linkLabels(links) : "—",
    ];
  });
  const links = list.map((a) => linksOf(a));
  return {
    title: `Lampiran B. Agenda dari tab Jadwal, ${label}`,
    note: list.length ? `${list.length} agenda. Tautan bukti dapat diklik.` : undefined,
    head: ["Tenggat", "Kode", "Judul agenda", "Bab / Sub", "Output", "PIC", "Status", "Selesai", "Catatan", "Bukti"],
    align: ["l", "l", "l", "l", "l", "l", "l", "l", "l", "l"],
    rows: rows.length ? rows : [["Tidak ada agenda pada periode ini.", "", "", "", "", "", "", "", "", ""]],
    weights: [1.6, 0.8, 3, 2.2, 2.4, 1.3, 1.4, 1.3, 1.8, 1.3],
    hrefs: links.map((l) => [undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, l.length ? l : undefined]),
    perSlide: 6,
    textLimit: 110,
  };
}

/** Laporan tahunan: ringkasan per bulan saja (daftar lengkapnya terlalu panjang). */
export function ringkasanTahunan(agenda: readonly Agenda[], plan: readonly PlanItem[], year: number, today: string): ReportTable {
  const rows: string[][] = [];
  const total = { n: 0, selesai: 0, berjalan: 0, tunda: 0, belum: 0, telat: 0, plan: 0 };
  for (let m = 1; m <= 12; m++) {
    const key = `${year}-${String(m).padStart(2, "0")}`;
    const own = agenda.filter((a) => a.status !== "Batal" && a.due.startsWith(key));
    const count = (s: Agenda["status"]) => own.filter((a) => a.status === s).length;
    const telat = own.filter((a) => terlambat(a, today)).length;
    const planCount = plan.filter((p) => p.date.startsWith(key)).length;
    const row = { n: own.length, selesai: count("Selesai"), berjalan: count("Berjalan"), tunda: count("Tunda"), belum: count("Belum"), telat, plan: planCount };
    for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += row[k];
    rows.push([MONTHS_SHORT_ID[m - 1]!, ...Object.values(row).map(String)]);
  }
  rows.push(["Total", ...Object.values(total).map(String)]);
  return {
    title: `Ringkasan agenda dan pekerjaan di luar agenda per bulan, ${year}`,
    note: "Agenda dihitung per bulan tenggatnya. Daftar lengkap tersedia di laporan harian, mingguan, dan bulanan.",
    head: ["Bulan", "Agenda", "Selesai", "Berjalan", "Tunda", "Belum", "Terlambat", "Pekerjaan di luar agenda"],
    align: ["l", "r", "r", "r", "r", "r", "r", "r"],
    rows,
    boldLast: true,
  };
}
