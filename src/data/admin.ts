import "server-only";

import { activityInUse, checkActivityFields, checkHolidayFields, checkPersonFields } from "@/domain/admin-rules";
import type { Role } from "@/domain/types";
import { dateToSerial } from "@/lib/time";
import { getTransport } from "@/sheets";
import { TAB } from "@/sheets/config";
import { logAction } from "./log";
import {
  invalidateMaster,
  KEGIATAN_FIRST_ROW,
  KEGIATAN_LAST_ROW,
  LIBUR_FIRST_ROW,
  LIBUR_LAST_ROW,
  PEGAWAI_FIRST_ROW,
  PEGAWAI_LAST_ROW,
  readMaster,
} from "./master";
import { activeManagerCount, saveAccount } from "./accounts";
import { isTestName } from "@/domain/test-account";
import { readEntriesFresh } from "./entries";
import { readTodosFresh } from "./todos";

/** `field` names the dialog column the message belongs to; without it the message is for the whole form. */
export type AdminResult = { ok: true } | { ok: false; error: string; field?: string };
const bad = (error: string, field?: string): AdminResult => ({ ok: false, error, field });

export interface PersonInput {
  /** Existing person's current name; empty to add a new one. */
  existing?: string;
  name: string;
  jabatan: string;
  hoursPerDay: number;
  role: Role;
  active: boolean;
}

/**
 * Names are the link between a person, their entries and the workbook's formulas, so an
 * existing person's name is fixed. Leaving a team means switching the account off, which
 * keeps every past entry attributable.
 */
export async function savePerson(actor: string, input: PersonInput): Promise<AdminResult> {
  const name = input.name.trim();
  const jabatan = input.jabatan.trim();
  const invalid = checkPersonFields({ name, jabatan, hoursPerDay: input.hoursPerDay });
  if (invalid) return bad(invalid.message, invalid.field);
  if (isTestName(name)) return bad("Nama itu dicadangkan untuk akun uji (Pengaturan, tab Akun uji).", "name");

  const master = await readMaster();
  const existing = input.existing ? master.people.find((p) => p.name === input.existing) : undefined;
  if (input.existing && !existing) return bad("Pegawai tidak ditemukan.");

  if (existing) {
    if (existing.role === "admin") {
      const demoting = input.role === "analyst" || !input.active;
      if (demoting && (await activeManagerCount(existing.name)) === 0) {
        return bad("Harus tersisa minimal satu Admin Analyst yang aktif.", "role");
      }
    }
    await getTransport().writeRanges([
      { range: `'${TAB.pegawai}'!C${existing.row}:D${existing.row}`, values: [[jabatan, input.hoursPerDay]] },
    ]);
  } else {
    if (master.people.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      return bad("Nama itu sudah ada.", "name");
    }
    const taken = new Set(master.people.map((p) => p.row));
    let row: number | null = null;
    for (let r = PEGAWAI_FIRST_ROW; r <= PEGAWAI_LAST_ROW; r++) {
      if (!taken.has(r)) { row = r; break; }
    }
    if (row === null) {
      return bad("Daftar pegawai penuh (8 orang, sesuai rumus di Database). Nonaktifkan pegawai lama atau perluas rumus di Database.");
    }
    await getTransport().writeRanges([
      { range: `'${TAB.pegawai}'!A${row}:D${row}`, values: [[row - PEGAWAI_FIRST_ROW + 1, name, jabatan, input.hoursPerDay]] },
    ]);
  }
  await saveAccount(actor, existing ? existing.name : name, input.role, input.active);
  invalidateMaster();
  await logAction(actor, existing ? "Ubah pegawai" : "Tambah pegawai", name, `${jabatan}, ${input.hoursPerDay} jam/hari`);
  return { ok: true };
}

export interface ActivityInput {
  existing?: string;
  name: string;
  code: string;
  group: string;
  description: string;
  frequency: string;
}

export async function saveActivity(actor: string, input: ActivityInput): Promise<AdminResult> {
  const name = input.name.trim();
  const code = input.code.trim().toUpperCase();
  const invalid = checkActivityFields({ name, code });
  if (invalid) return bad(invalid.message, invalid.field);

  const master = await readMaster();
  if (!master.groups.includes(input.group)) return bad("Pilih kelompok dari daftar.", "group");
  const existing = input.existing ? master.activities.find((a) => a.name === input.existing) : undefined;
  if (input.existing && !existing) return bad("Kegiatan tidak ditemukan.");
  if (master.activities.some((a) => a.code === code && a !== existing)) return bad(`Kode ${code} sudah dipakai kegiatan lain.`, "code");
  if (!existing && master.activities.some((a) => a.name.toLowerCase() === name.toLowerCase())) {
    return bad("Nama kegiatan itu sudah ada.", "name");
  }

  let row = existing?.row ?? null;
  if (row === null) {
    const taken = new Set(master.activities.map((a) => a.row));
    for (let r = KEGIATAN_FIRST_ROW; r <= KEGIATAN_LAST_ROW; r++) {
      if (!taken.has(r)) { row = r; break; }
    }
  }
  if (row === null) return bad("Daftar kegiatan penuh (69 baris, sesuai rumus di Database).");

  await getTransport().writeRanges([
    {
      range: `'${TAB.kegiatan}'!A${row}:E${row}`,
      values: [[existing ? existing.name : name, code, input.group, input.description.trim(), input.frequency.trim() || "Berkala"]],
    },
  ]);
  invalidateMaster();
  await logAction(actor, existing ? "Ubah kegiatan" : "Tambah kegiatan", name, `${code} · ${input.group}`);
  return { ok: true };
}

export async function deleteActivity(actor: string, name: string): Promise<AdminResult> {
  const master = await readMaster();
  const activity = master.activities.find((a) => a.name === name);
  if (!activity) return bad("Kegiatan tidak ditemukan.");
  // Fresh reads: this decision deletes data, so a cached list must not decide it.
  const [entries, todos] = await Promise.all([readEntriesFresh(), readTodosFresh()]);
  const usedBy = activityInUse(name, entries, todos);
  if (usedBy === "entries") return bad("Kegiatan ini sudah dipakai di Input Harian, jadi tidak bisa dihapus.");
  if (usedBy === "todos") {
    return bad("Kegiatan ini masih dipakai rencana kerja yang belum selesai (Belum atau Berjalan), jadi tidak bisa dihapus.");
  }
  await getTransport().clearRanges([`'${TAB.kegiatan}'!A${activity.row}:E${activity.row}`]);
  invalidateMaster();
  await logAction(actor, "Hapus kegiatan", name, activity.code);
  return { ok: true };
}

export async function addHoliday(
  actor: string,
  input: { date: string; name: string; kind: string },
): Promise<AdminResult> {
  const invalid = checkHolidayFields(input);
  if (invalid) return bad(invalid.message, invalid.field);
  const master = await readMaster();
  if (master.holidays.some((h) => h.date === input.date)) return bad("Tanggal itu sudah ada di daftar libur.", "date");
  const taken = new Set(master.holidays.map((h) => h.row));
  let row: number | null = null;
  for (let r = LIBUR_FIRST_ROW; r <= LIBUR_LAST_ROW; r++) {
    if (!taken.has(r)) { row = r; break; }
  }
  if (row === null) return bad("Daftar libur penuh (40 baris).");
  await getTransport().writeRanges([
    { range: `'${TAB.libur}'!A${row}:C${row}`, values: [[dateToSerial(input.date), input.name.trim(), input.kind]] },
  ]);
  invalidateMaster();
  await logAction(actor, "Tambah libur", input.date, `${input.kind}: ${input.name.trim()}`);
  return { ok: true };
}

export async function deleteHoliday(actor: string, date: string): Promise<AdminResult> {
  const master = await readMaster();
  const holiday = master.holidays.find((h) => h.date === date);
  if (!holiday) return bad("Tanggal libur tidak ditemukan.");
  await getTransport().clearRanges([`'${TAB.libur}'!A${holiday.row}:C${holiday.row}`]);
  invalidateMaster();
  await logAction(actor, "Hapus libur", date, holiday.name);
  return { ok: true };
}
