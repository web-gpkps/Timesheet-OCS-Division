import "server-only";

import type { Role } from "@/domain/types";
import { dateToSerial, isIsoDate } from "@/lib/time";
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
import { readEntries } from "./entries";

export type AdminResult = { ok: true } | { ok: false; error: string };
const bad = (error: string): AdminResult => ({ ok: false, error });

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
  if (!name || name.length > 60) return bad("Nama wajib diisi (maksimal 60 karakter).");
  if (!jabatan) return bad("Jabatan wajib diisi.");
  if (!Number.isFinite(input.hoursPerDay) || input.hoursPerDay <= 0 || input.hoursPerDay > 12) {
    return bad("Jam efektif per hari harus antara 1 dan 12.");
  }
  // The workbook's report formulas look for "Head" / "Analyst" in the job title.
  if (!/head|analyst/i.test(jabatan)) {
    return bad("Jabatan harus memuat kata “Head” atau “Analyst” agar laporan menghitungnya dengan benar.");
  }

  const master = await readMaster();
  const existing = input.existing ? master.people.find((p) => p.name === input.existing) : undefined;
  if (input.existing && !existing) return bad("Pegawai tidak ditemukan.");

  if (existing) {
    if (existing.role === "admin") {
      const demoting = input.role === "analyst" || !input.active;
      if (demoting && (await activeManagerCount(existing.name)) === 0) {
        return bad("Harus tersisa minimal satu Admin Analyst yang aktif.");
      }
    }
    await getTransport().writeRanges([
      { range: `'${TAB.pegawai}'!C${existing.row}:D${existing.row}`, values: [[jabatan, input.hoursPerDay]] },
    ]);
  } else {
    if (master.people.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      return bad("Nama itu sudah ada.");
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
  if (!name || name.length > 80) return bad("Nama kegiatan wajib diisi (maksimal 80 karakter).");
  if (!/^[A-Z]\d{2}$/.test(code)) return bad("Kode harus satu huruf dan dua angka, contoh K48 atau X07.");

  const master = await readMaster();
  if (!master.groups.includes(input.group)) return bad("Pilih kelompok dari daftar.");
  const existing = input.existing ? master.activities.find((a) => a.name === input.existing) : undefined;
  if (input.existing && !existing) return bad("Kegiatan tidak ditemukan.");
  if (master.activities.some((a) => a.code === code && a !== existing)) return bad(`Kode ${code} sudah dipakai kegiatan lain.`);
  if (!existing && master.activities.some((a) => a.name.toLowerCase() === name.toLowerCase())) {
    return bad("Nama kegiatan itu sudah ada.");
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
  if ((await readEntries()).some((e) => e.activity === name)) {
    return bad("Kegiatan ini sudah dipakai di Input Harian, jadi tidak bisa dihapus.");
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
  if (!isIsoDate(input.date)) return bad("Tanggal tidak valid.");
  if (!input.name.trim()) return bad("Keterangan wajib diisi.");
  if (input.kind !== "Libur nasional" && input.kind !== "Cuti bersama") return bad("Pilih jenis libur.");
  const master = await readMaster();
  if (master.holidays.some((h) => h.date === input.date)) return bad("Tanggal itu sudah ada di daftar libur.");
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
