import "server-only";

import { roleFromLabel } from "@/domain/access";
import type { Role, SessionUser } from "@/domain/types";
import { ROLE_LABEL } from "@/domain/types";
import { PIN_PATTERN, hashPin, verifyPin } from "@/lib/pin";
import { getTransport } from "@/sheets";
import { TAB } from "@/sheets/config";
import type { CellValue } from "@/sheets/transport";
import { logAction, stamp } from "./log";
import { invalidateMaster, readMaster } from "./master";

const RANGE = `'${TAB.akun}'!A2:H`;
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;

const text = (v: CellValue | undefined): string => (v === undefined ? "" : String(v).trim());

interface AccountRow {
  row: number;
  name: string;
  role: Role | null;
  hash: string;
  mustChange: boolean;
  failures: number;
  lockedUntil: number;
  active: boolean;
}

async function loadAccounts(): Promise<AccountRow[]> {
  const rows = await getTransport().readRange(RANGE);
  const out: AccountRow[] = [];
  rows.forEach((r, index) => {
    const name = text(r[0]);
    if (!name) return;
    out.push({
      row: index + 2,
      name,
      role: roleFromLabel(text(r[1])),
      hash: text(r[2]),
      mustChange: text(r[3]).toUpperCase() === "YA",
      failures: Number(r[4]) || 0,
      lockedUntil: Number(r[5]) || 0,
      active: text(r[7]).toUpperCase() !== "TIDAK",
    });
  });
  return out;
}

export type LoginResult =
  | { ok: true; user: SessionUser }
  | { ok: false; error: string };

/** Same message for "no such person" and "wrong PIN", so the form does not reveal which names exist. */
const BAD_CREDENTIALS = "Nama atau kata sandi salah.";

export async function login(name: string, pin: string): Promise<LoginResult> {
  if (!PIN_PATTERN.test(pin)) return { ok: false, error: "Nama atau kata sandi salah." };
  const accounts = await loadAccounts();
  const account = accounts.find((a) => a.name === name);
  if (!account || !account.active || !account.role || !account.hash) {
    return { ok: false, error: BAD_CREDENTIALS };
  }
  const now = Date.now();
  if (account.lockedUntil > now) {
    const minutes = Math.ceil((account.lockedUntil - now) / 60_000);
    return { ok: false, error: `Akun terkunci karena terlalu banyak percobaan. Coba lagi dalam ${minutes} menit.` };
  }
  const write = (failures: number, lockedUntil: number, lastLogin?: string) =>
    getTransport().writeRanges([
      lastLogin === undefined
        ? { range: `'${TAB.akun}'!E${account.row}:F${account.row}`, values: [[failures, lockedUntil]] }
        : { range: `'${TAB.akun}'!E${account.row}:G${account.row}`, values: [[failures, lockedUntil, lastLogin]] },
    ]);

  if (!verifyPin(pin, account.hash)) {
    const failures = account.failures + 1;
    const locked = failures >= MAX_FAILURES;
    await write(locked ? 0 : failures, locked ? now + LOCK_MINUTES * 60_000 : 0);
    await logAction(name, locked ? "Login terkunci" : "Login gagal", name, `percobaan ke-${failures}`);
    return {
      ok: false,
      error: locked
        ? `Terlalu banyak percobaan. Akun dikunci ${LOCK_MINUTES} menit.`
        : BAD_CREDENTIALS,
    };
  }
  await write(0, 0, stamp());
  const master = await readMaster();
  const person = master.people.find((p) => p.name === name);
  return {
    ok: true,
    user: {
      name,
      role: account.role,
      jabatan: person?.jabatan ?? "",
      mustChangePin: account.mustChange,
    },
  };
}

/** Resolves the signed-in user from the sheet on every request, so a deactivated account stops working at once. */
export async function userByName(name: string): Promise<SessionUser | null> {
  const master = await readMaster();
  const person = master.people.find((p) => p.name === name);
  if (!person || !person.role || !person.active || !person.hasPin) return null;
  return {
    name: person.name,
    role: person.role,
    jabatan: person.jabatan,
    mustChangePin: person.mustChangePin,
  };
}

export async function setPin(
  actor: string,
  target: string,
  pin: string,
  mustChange: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!PIN_PATTERN.test(pin)) return { ok: false, error: "Kata sandi harus 6–64 karakter tanpa spasi." };
  if (/^(\d)\1{5}$/.test(pin) || pin === "123456" || pin === "654321") {
    return { ok: false, error: "Kata sandi terlalu mudah ditebak." };
  }
  const account = (await loadAccounts()).find((a) => a.name === target);
  if (!account) return { ok: false, error: "Akun tidak ditemukan." };
  await getTransport().writeRanges([
    {
      range: `'${TAB.akun}'!C${account.row}:F${account.row}`,
      values: [[hashPin(pin), mustChange ? "YA" : "TIDAK", 0, 0]],
    },
  ]);
  invalidateMaster();
  await logAction(actor, actor === target ? "Ganti PIN" : "Reset PIN", target, mustChange ? "wajib ganti saat login" : "");
  return { ok: true };
}

export async function verifyCurrentPin(name: string, pin: string): Promise<boolean> {
  const account = (await loadAccounts()).find((a) => a.name === name);
  return !!account && !!account.hash && verifyPin(pin, account.hash);
}

/** Create or update the account row for a person: role and active flag only (PIN is set separately). */
export async function saveAccount(
  actor: string,
  name: string,
  role: Role,
  active: boolean,
): Promise<void> {
  const accounts = await loadAccounts();
  const existing = accounts.find((a) => a.name === name);
  if (existing) {
    await getTransport().writeRanges([
      { range: `'${TAB.akun}'!B${existing.row}:B${existing.row}`, values: [[ROLE_LABEL[role]]] },
      { range: `'${TAB.akun}'!H${existing.row}:H${existing.row}`, values: [[active ? "YA" : "TIDAK"]] },
    ]);
  } else {
    await getTransport().appendRows(TAB.akun, [[name, ROLE_LABEL[role], "", "YA", 0, 0, "", active ? "YA" : "TIDAK"]]);
  }
  invalidateMaster();
  await logAction(actor, "Ubah akun", name, `${ROLE_LABEL[role]}, ${active ? "aktif" : "nonaktif"}`);
}

/** How many accounts are active Admin Analysts; the last one cannot be demoted or disabled. */
export async function activeManagerCount(excluding?: string): Promise<number> {
  const master = await readMaster();
  return master.people.filter(
    (p) => p.name !== excluding && p.active && p.hasPin && p.role === "admin",
  ).length;
}
