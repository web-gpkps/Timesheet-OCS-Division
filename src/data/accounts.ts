import "server-only";

import { randomBytes } from "node:crypto";
import { roleFromLabel } from "@/domain/access";
import { isTestName } from "@/domain/test-account";
import type { Role, SessionUser } from "@/domain/types";
import { ROLE_LABEL } from "@/domain/types";
import { PIN_PATTERN, hashPin, verifyPin } from "@/lib/pin";
import { authEmailFor } from "@/lib/auth-email";
import { supabaseAdmin, supabaseSession } from "@/lib/supabase";
import { getSupabaseTransport, getTransport } from "@/sheets";
import { TAB } from "@/sheets/config";
import type { CellValue } from "@/sheets/transport";
import { logAction, stamp } from "./log";
import { invalidateMaster, readMaster } from "./master";

const RANGE = `'${TAB.akun}'!A2:H`;
const MAX_FAILURES = 5;
/** Jeda setelah terlalu banyak kata sandi salah. Layar Masuk menampilkan hitung mundurnya. */
const LOCK_MINUTES = 1;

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
  /** `lockSeconds`: akun sedang dikunci, sisa detiknya (untuk hitung mundur di layar Masuk). */
  | { ok: false; error: string; lockSeconds?: number };

const LOCKED = "Akun dikunci sementara karena terlalu banyak kata sandi salah.";

/** Same message for "no such person" and "wrong PIN", so the form does not reveal which names exist. */
const BAD_CREDENTIALS = "Nama atau kata sandi salah.";

// ── Supabase Auth ─────────────────────────────────────────────────────────────
// Kata sandi dan sesi dikelola Supabase Auth; tabel `profiles` menyimpan nama, peran, aktif, dan penghitung gagal login.

const supabaseDb = () => {
  const db = getSupabaseTransport();
  if (!db) throw new Error("Penyimpanan Supabase tidak aktif.");
  return db;
};

export { authEmailFor } from "@/lib/auth-email";

interface LoginBegin {
  id: string;
  email: string;
  aktif: boolean;
  terkunci_hingga: string | null;
}

async function loginSupabase(name: string, pin: string): Promise<LoginResult> {
  const db = supabaseDb();
  const begin = await db.call<LoginBegin | null>("ts_login_begin", { p_nama: name });
  if (!begin || !begin.aktif) return { ok: false, error: BAD_CREDENTIALS };
  const lockedUntil = begin.terkunci_hingga ? Date.parse(begin.terkunci_hingga) : 0;
  if (lockedUntil > Date.now()) {
    return { ok: false, error: LOCKED, lockSeconds: Math.ceil((lockedUntil - Date.now()) / 1000) };
  }
  let { error } = await (await supabaseSession()).auth.signInWithPassword({ email: begin.email, password: pin });
  if (error && error.status !== 429) {
    // Kata sandi lama (hash scrypt dari tab Akun): bila cocok, pasang yang sama ke Supabase Auth lalu masuk.
    const legacy = await db.call<string | null>("ts_legacy_hash", { p_nama: name });
    if (legacy && verifyPin(pin, legacy)) {
      const set = await supabaseAdmin().auth.admin.updateUserById(begin.id, { password: pin });
      if (!set.error) {
        await db.call("ts_legacy_clear", { p_id: begin.id });
        error = (await (await supabaseSession()).auth.signInWithPassword({ email: begin.email, password: pin })).error;
      }
    }
  }
  if (error) {
    if (error.status === 429) return { ok: false, error: "Terlalu banyak percobaan masuk. Coba lagi beberapa menit lagi." };
    const state = await db.call<{ terkunci_hingga: string | null; gagal: number } | null>("ts_login_fail", {
      p_nama: name,
      p_max: MAX_FAILURES,
      p_lock_minutes: LOCK_MINUTES,
    });
    const locked = !!state?.terkunci_hingga && Date.parse(state.terkunci_hingga) > Date.now();
    await logAction(name, locked ? "Login terkunci" : "Login gagal", name, `percobaan ke-${locked ? MAX_FAILURES : (state?.gagal ?? "?")}`);
    return locked ? { ok: false, error: LOCKED, lockSeconds: LOCK_MINUTES * 60 } : { ok: false, error: BAD_CREDENTIALS };
  }
  await db.call("ts_login_ok", { p_id: begin.id });
  invalidateMaster();
  const user = await userByName(name);
  if (!user) return { ok: false, error: BAD_CREDENTIALS };
  return { ok: true, user };
}

export async function login(name: string, pin: string): Promise<LoginResult> {
  if (!PIN_PATTERN.test(pin)) return { ok: false, error: "Nama atau kata sandi salah." };
  if (getSupabaseTransport()) return loginSupabase(name, pin);
  const accounts = await loadAccounts();
  const account = accounts.find((a) => a.name === name);
  if (!account || !account.active || !account.role || !account.hash) {
    return { ok: false, error: BAD_CREDENTIALS };
  }
  const now = Date.now();
  if (account.lockedUntil > now) {
    return { ok: false, error: LOCKED, lockSeconds: Math.ceil((account.lockedUntil - now) / 1000) };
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
    return locked ? { ok: false, error: LOCKED, lockSeconds: LOCK_MINUTES * 60 } : { ok: false, error: BAD_CREDENTIALS };
  }
  await write(0, 0, stamp());
  const user = await userByName(name);
  if (!user) return { ok: false, error: BAD_CREDENTIALS };
  return { ok: true, user };
}

/** Resolves the signed-in user from the sheet on every request, so a deactivated account stops working at once. */
export async function userByName(name: string): Promise<SessionUser | null> {
  const master = await readMaster();
  if (isTestName(name)) {
    // Akun uji: bukan pegawai (tidak ada di `people`). Hak ubahnya seperti Analyst, hak lihatnya lewat `test`.
    const t = master.testAccount;
    if (!t || !t.active || !t.hasPin) return null;
    return { name: t.name, role: "analyst", jabatan: t.jabatan, mustChangePin: t.mustChangePin, test: true };
  }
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
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!PIN_PATTERN.test(pin)) return { ok: false, error: "Kata sandi harus 6–64 karakter tanpa spasi." };
  if (/^(\d)\1{5}$/.test(pin) || pin === "123456" || pin === "654321") {
    return { ok: false, error: "Kata sandi terlalu mudah ditebak." };
  }
  if (getSupabaseTransport()) {
    const db = supabaseDb();
    const id = await db.call<string | null>("ts_profile_id", { p_nama: target });
    if (!id) return { ok: false, error: "Akun tidak ditemukan." };
    const { error } = await supabaseAdmin().auth.admin.updateUserById(id, { password: pin });
    if (error) return { ok: false, error: "Kata sandi ditolak. Coba kata sandi lain." };
    await db.call("ts_profile_must_change", { p_nama: target, p_wajib: false });
    await db.call("ts_legacy_clear", { p_id: id });
    invalidateMaster();
    await logAction(actor, actor === target ? "Ganti PIN" : "Reset PIN", target, "");
    return { ok: true };
  }
  const account = (await loadAccounts()).find((a) => a.name === target);
  if (!account) return { ok: false, error: "Akun tidak ditemukan." };
  await getTransport().writeRanges([
    {
      range: `'${TAB.akun}'!C${account.row}:F${account.row}`,
      values: [[hashPin(pin), "TIDAK", 0, 0]],
    },
  ]);
  invalidateMaster();
  await logAction(actor, actor === target ? "Ganti PIN" : "Reset PIN", target, "");
  return { ok: true };
}

/** Create or update the account row for a person: role and active flag only (PIN is set separately). */
export async function saveAccount(
  actor: string,
  name: string,
  role: Role,
  active: boolean,
): Promise<void> {
  if (getSupabaseTransport()) return saveAccountSupabase(actor, name, role, active);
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

async function saveAccountSupabase(actor: string, name: string, role: Role, active: boolean): Promise<void> {
  const db = supabaseDb();
  const admin = supabaseAdmin();
  let id = await db.call<string | null>("ts_profile_id", { p_nama: name });
  if (id) {
    await db.call("ts_profile_role", { p_nama: name, p_peran: ROLE_LABEL[role], p_aktif: active });
  } else {
    // Akun baru: kata sandi acak yang tidak diketahui siapa pun sampai admin mengaturnya (Atur kata sandi).
    const created = await admin.auth.admin.createUser({
      email: authEmailFor(name),
      password: randomBytes(24).toString("base64url"),
      email_confirm: true,
      app_metadata: { nama: name },
    });
    if (created.error || !created.data.user) throw new Error("Akun gagal dibuat.");
    id = created.data.user.id;
    await db.call("ts_profile_save", { p_id: id, p_nama: name, p_peran: ROLE_LABEL[role], p_aktif: active, p_wajib: false });
  }
  // Akun nonaktif juga tidak bisa menyegarkan token (ban), bukan hanya ditolak oleh aplikasi.
  await admin.auth.admin.updateUserById(id, { ban_duration: active ? "none" : "876000h" });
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
