import "server-only";

import { roleFromLabel } from "@/domain/access";
import type { Activity, Holiday, Person, Role } from "@/domain/types";
import { ROLE_LABEL } from "@/domain/types";
import { serialToDate } from "@/lib/time";
import { getTransport } from "@/sheets";
import { TAB } from "@/sheets/config";
import type { CellValue } from "@/sheets/transport";

export interface MasterData {
  people: Person[];
  activities: Activity[];
  holidays: Holiday[];
  /** ABK standard hours per month, keyed by activity group (sheet `Laporan Direksi` F29:F37). */
  abk: Record<string, number>;
  groups: string[];
}

export const PEGAWAI_FIRST_ROW = 5;
export const PEGAWAI_LAST_ROW = 12;
export const KEGIATAN_FIRST_ROW = 5;
export const KEGIATAN_LAST_ROW = 73;
export const LIBUR_FIRST_ROW = 5;
export const LIBUR_LAST_ROW = 44;

const text = (v: CellValue | undefined): string => (v === undefined ? "" : String(v).trim());
const num = (v: CellValue | undefined, fallback = 0): number => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : fallback;
};

/**
 * Master data changes rarely and is read on every page, so it is held for a short time
 * to protect the Sheets read quota (~60/minute). Writes made through the app drop it at
 * once; a hand edit in the spreadsheet shows up within the TTL.
 */
const TTL_MS = 20_000;
const store = globalThis as typeof globalThis & {
  __tsMaster?: { at: number; value: Promise<MasterData> };
};

export function invalidateMaster(): void {
  store.__tsMaster = undefined;
}

export function readMaster(): Promise<MasterData> {
  const cached = store.__tsMaster;
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value;
  const value = load();
  store.__tsMaster = { at: Date.now(), value };
  value.catch(() => {
    if (store.__tsMaster?.value === value) store.__tsMaster = undefined;
  });
  return value;
}

async function load(): Promise<MasterData> {
  const t = getTransport();
  // cacheMs 0: dibaca segar tiap TTL di atas, tetapi memakai cadangan bila Google menolak.
  const keep = { cacheMs: 0 };
  const [pegawai, akun, kegiatan, libur, laporan] = await Promise.all([
    t.readRange(`'${TAB.pegawai}'!A${PEGAWAI_FIRST_ROW}:D${PEGAWAI_LAST_ROW}`, keep),
    t.readRange(`'${TAB.akun}'!A2:H`, keep),
    t.readRange(`'${TAB.kegiatan}'!A${KEGIATAN_FIRST_ROW}:G${KEGIATAN_LAST_ROW}`, keep),
    t.readRange(`'${TAB.libur}'!A${LIBUR_FIRST_ROW}:C${LIBUR_LAST_ROW}`, keep),
    t.readRange(`'${TAB.laporan}'!B29:F37`, keep),
  ]);

  const accounts = new Map(akun.map((row) => [text(row[0]).toLowerCase(), row]));
  const people: Person[] = [];
  pegawai.forEach((row, index) => {
    const name = text(row[1]);
    if (!name) return;
    const account = accounts.get(name.toLowerCase());
    people.push({
      name,
      jabatan: text(row[2]),
      hoursPerDay: num(row[3], 6),
      role: account ? roleFromLabel(text(account[1])) : null,
      active: account ? text(account[7]).toUpperCase() !== "TIDAK" : false,
      hasPin: account ? text(account[2]) !== "" : false,
      mustChangePin: account ? text(account[3]).toUpperCase() === "YA" : false,
      row: PEGAWAI_FIRST_ROW + index,
    });
  });

  const activities: Activity[] = [];
  const groups: string[] = [];
  kegiatan.forEach((row, index) => {
    if (text(row[6])) groups.push(text(row[6]));
    const name = text(row[0]);
    if (!name) return;
    activities.push({
      name,
      code: text(row[1]),
      group: text(row[2]),
      description: text(row[3]),
      frequency: text(row[4]),
      row: KEGIATAN_FIRST_ROW + index,
    });
  });

  const holidays: Holiday[] = [];
  libur.forEach((row, index) => {
    const raw = row[0];
    if (raw === undefined || raw === "") return;
    const date = typeof raw === "number" ? serialToDate(raw) : text(raw).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    holidays.push({
      date,
      name: text(row[1]),
      kind: text(row[2]),
      row: LIBUR_FIRST_ROW + index,
    });
  });

  const abk: Record<string, number> = {};
  for (const row of laporan) {
    const group = text(row[0]);
    if (group && typeof row[4] === "number") abk[group] = row[4];
  }

  return { people, activities, holidays, abk, groups };
}

export const roleLabelOf = (role: Role | null): string => (role ? ROLE_LABEL[role] : "—");
