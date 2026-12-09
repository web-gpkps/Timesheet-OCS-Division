import "server-only";

import { cache } from "react";
import { AGENDA_STATUSES, ownedBy, type Agenda, type AgendaStatus } from "@/domain/jadwal";
import type { SessionUser } from "@/domain/types";
import { dateToSerial, serialToDate, todayJakarta } from "@/lib/time";
import { getTransport } from "@/sheets";
import { TAB } from "@/sheets/config";
import type { CellValue, ReadOptions } from "@/sheets/transport";
import { deleteEntry, findRunningEntry } from "./entries";
import { logAction } from "./log";
import { readMaster } from "./master";
import { randomBytes } from "node:crypto";
import type { AgendaInput } from "@/domain/validate";

const RANGE = `'${TAB.jadwal}'!A2:P`;
const text = (v: CellValue | undefined): string => (v === undefined ? "" : String(v).trim());

/** Tanggal di sheet berupa angka serial (RAW) atau teks `YYYY-MM-DD`. */
function dateCell(v: CellValue | undefined): string {
  if (typeof v === "number") return serialToDate(v);
  const t = text(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : "";
}

async function load(options?: ReadOptions): Promise<Agenda[]> {
  let rows: CellValue[][];
  try {
    rows = await getTransport().readRange(RANGE, options);
  } catch (error) {
    // Tab Jadwal belum dibuat (impor belum dijalankan): halaman tetap jalan tanpa agenda.
    if (/Unable to parse range|not found/i.test(error instanceof Error ? error.message : "")) return [];
    throw error;
  }
  const out: Agenda[] = [];
  rows.forEach((c, index) => {
    const id = text(c[0]);
    const due = dateCell(c[2]);
    if (!id || !due) return;
    const status = text(c[10]) as AgendaStatus;
    out.push({
      id,
      start: dateCell(c[1]) || due,
      due,
      code: text(c[3]),
      title: text(c[4]),
      bab: text(c[5]),
      sub: text(c[6]),
      output: text(c[7]),
      pic: text(c[8]),
      owners: text(c[9]),
      status: AGENDA_STATUSES.includes(status) ? status : "Belum",
      doneDate: dateCell(c[11]),
      link: text(c[12]),
      note: text(c[13]),
      reminder: text(c[14]),
      source: text(c[15]),
      row: index + 2,
    });
  });
  return out;
}

export const readAgenda = cache(async (): Promise<Agenda[]> => load({ cacheMs: 10_000 }));

export type AgendaResult = { ok: true; agenda: Agenda } | { ok: false; error: string };

/** Pemilik agenda, atau Admin Analyst. Division Head hanya melihat. */
async function authorize(user: SessionUser, id: string): Promise<AgendaResult> {
  const found = (await load()).find((a) => a.id === id);
  if (!found) return { ok: false, error: "Agenda tidak ditemukan." };
  if (user.role !== "admin") {
    const master = await readMaster();
    const me = master.people.find((p) => p.name === user.name);
    if (!me || !ownedBy(found, me)) return { ok: false, error: "Agenda ini bukan tanggung jawab Anda." };
  }
  return { ok: true, agenda: found };
}

export const authorizeAgenda = authorize;

export async function setAgendaStatus(
  user: SessionUser,
  id: string,
  status: AgendaStatus,
  options: { link?: string; note?: string } = {},
): Promise<AgendaResult> {
  if (!AGENDA_STATUSES.includes(status)) return { ok: false, error: "Status tidak valid." };
  const auth = await authorize(user, id);
  if (!auth.ok) return auth;
  const a = auth.agenda;
  // Agenda Selesai hanya bisa dibuka kembali oleh Admin (menu Selesai), juga bila permintaan dibuat langsung ke server.
  if (a.status === "Selesai" && status !== "Selesai" && user.role !== "admin") {
    return { ok: false, error: "Hanya Admin yang dapat mengubah agenda yang sudah Selesai." };
  }

  const updates = [
    {
      range: `'${TAB.jadwal}'!K${a.row}:L${a.row}`,
      values: [[status, status === "Selesai" ? dateToSerial(todayJakarta()) : ""]] as CellValue[][],
    },
  ];
  if (options.link && !a.link.split("\n").includes(options.link)) {
    updates.push({
      range: `'${TAB.jadwal}'!M${a.row}`,
      values: [[a.link ? `${a.link}\n${options.link}` : options.link]],
    });
  }
  if (options.note) {
    const line = `${todayJakarta()} ${user.name}: ${options.note}`;
    updates.push({ range: `'${TAB.jadwal}'!N${a.row}`, values: [[a.note ? `${a.note}\n${line}` : line]] });
  }
  await getTransport().writeRanges(updates);
  await logAction(user.name, `Agenda ${status}`, a.id, a.title);
  return { ok: true, agenda: { ...a, status } };
}

/**
 * Mengembalikan agenda ke keadaan semula (Belum, tanpa tanggal selesai) bila salah pencet Mulai/Selesai/Tunda.
 * Timer berjalan milik pengguna yang dimulai dari agenda ini (uraian sama dengan judul) ikut dibatalkan; pekerjaan
 * yang sudah selesai tidak disentuh. Aman diulang. Selalu dicatat ke Log Aktivitas.
 */
export async function resetAgenda(
  user: SessionUser,
  id: string,
): Promise<(AgendaResult & { ok: true; timerCancelled: boolean }) | { ok: false; error: string }> {
  const auth = await authorize(user, id);
  if (!auth.ok) return auth;
  const a = auth.agenda;
  if (a.status === "Selesai" && user.role !== "admin") {
    return { ok: false, error: "Hanya Admin yang dapat mengembalikan agenda yang sudah Selesai." };
  }

  let timerCancelled = false;
  const running = await findRunningEntry(user.name, a.title.slice(0, 500));
  if (running) {
    const removed = await deleteEntry(user, running.id, "Agenda dikembalikan ke belum mulai");
    if (!removed.ok) return { ok: false, error: Object.values(removed.errors)[0] ?? "Timer agenda ini gagal dibatalkan." };
    timerCancelled = true;
  }
  if (a.status !== "Belum" || a.doneDate) {
    await getTransport().writeRanges([{ range: `'${TAB.jadwal}'!K${a.row}:L${a.row}`, values: [["Belum", ""]] }]);
  }
  await logAction(
    user.name,
    "Agenda Dikembalikan",
    a.id,
    `dari ${a.status}${a.doneDate ? ` (selesai ${a.doneDate})` : ""}; timer dibatalkan: ${timerCancelled ? "ya" : "tidak"} | ${a.title}`,
  );
  return { ok: true, agenda: { ...a, status: "Belum", doneDate: "" }, timerCancelled };
}

const newAgendaId = (): string => `m${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;

/**
 * Admin menambah satu agenda ke tab Jadwal. Tempatnya di dashboard (Hari ini / Minggu ini / Bulan ini / Mendatang)
 * ditentukan sendiri oleh `agendaWindows` dari tanggalnya. Tanpa pengingat email (kolom Pengingat "-").
 */
export async function createAgenda(user: SessionUser, input: AgendaInput): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (user.role !== "admin") return { ok: false, error: "Hanya Admin yang dapat menambah agenda." };
  const master = await readMaster();
  const activity = master.activities.find((a) => a.name === input.activity);
  if (!activity) return { ok: false, error: "Kegiatan tidak ada di daftar." };
  const id = newAgendaId();
  await getTransport().appendRows(TAB.jadwal, [
    [id, input.start, input.due, activity.code, input.title, activity.group, activity.name, input.output, input.owners, input.owners, "Belum", "", "", "", "-", "manual"],
  ]);
  await logAction(user.name, "Agenda Ditambah", id, `${input.start === input.due ? input.due : `${input.start} s.d. ${input.due}`} | ${input.title}`);
  return { ok: true, id };
}
