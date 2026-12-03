"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  login,
  setPin,
  verifyCurrentPin,
} from "@/data/accounts";
import {
  addHoliday,
  deleteActivity,
  deleteHoliday,
  saveActivity,
  savePerson,
  type AdminResult,
} from "@/data/admin";
import {
  appendEvidenceLink,
  createManualEntry,
  deleteEntry,
  finishEntry,
  startEntry,
  updateEntry,
} from "@/data/entries";
import { readMaster } from "@/data/master";
import { cancelTodo, createTodo } from "@/data/todos";
import { isManager } from "@/domain/access";
import { ROLE_LABEL, type Role } from "@/domain/types";
import {
  validateEntry,
  validateFinish,
  validateStart,
  validateTodo,
  type FieldErrors,
} from "@/domain/validate";
import { requireAdmin, requireUser } from "@/lib/auth";
import { PIN_PATTERN } from "@/lib/pin";
import { createSessionToken, SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/session";
import { todayJakarta } from "@/lib/time";

export type ActionResult = { ok: true } | { ok: false; errors: FieldErrors };

const failure = (message: string, field = "form"): ActionResult => ({
  ok: false,
  errors: { [field]: message },
});

function refresh() {
  revalidatePath("/", "layout");
}

/** A server action is a public endpoint: anything unexpected becomes a generic message, never a stack trace. */
async function guarded(work: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await work();
  } catch (error) {
    console.error("Aksi gagal", error);
    return failure("Gagal menyimpan ke Google Sheets. Coba lagi sebentar lagi; jika berulang, hubungi admin.");
  }
}

// ── Session ───────────────────────────────────────────────────────────────

export async function loginAction(name: string, pin: string): Promise<ActionResult> {
  if (typeof name !== "string" || typeof pin !== "string") return failure("Data tidak valid.");
  return guarded(async () => {
    const result = await login(name, pin);
    if (!result.ok) return failure(result.error);
    (await cookies()).set(SESSION_COOKIE, createSessionToken(result.user.name), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });
    return { ok: true as const };
  });
}

export async function logoutAction(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}

export async function changePinAction(current: string, next: string): Promise<ActionResult> {
  const user = await requireUser({ allowPinChange: true });
  return guarded(async () => {
    if (!(await verifyCurrentPin(user.name, current))) return failure("Kata sandi saat ini salah.", "current");
    if (!PIN_PATTERN.test(next)) return failure("Kata sandi baru harus 6–64 karakter tanpa spasi.", "next");
    if (next === current) return failure("Kata sandi baru harus berbeda dari kata sandi saat ini.", "next");
    const result = await setPin(user.name, user.name, next, false);
    if (!result.ok) return failure(result.error, "next");
    refresh();
    return { ok: true as const };
  });
}

// ── Work: timer ───────────────────────────────────────────────────────────

export async function startAction(raw: unknown): Promise<ActionResult> {
  const user = await requireUser();
  return guarded(async () => {
    const master = await readMaster();
    const parsed = validateStart(raw, master.activities);
    if (!parsed.ok) return parsed;
    const result = await startEntry(user, parsed.value);
    if (!result.ok) return result;
    refresh();
    return { ok: true as const };
  });
}

export async function finishAction(id: string, raw: unknown): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof id !== "string" || !id) return failure("Pekerjaan tidak valid.");
  return guarded(async () => {
    const parsed = validateFinish(raw);
    if (!parsed.ok) return parsed;
    const result = await finishEntry(user, id, parsed.value);
    if (!result.ok) return result;
    refresh();
    return { ok: true as const };
  });
}

// ── Work: manual entry, correction, delete, evidence link ─────────────────

export async function manualEntryAction(raw: unknown): Promise<ActionResult> {
  const user = await requireUser();
  return guarded(async () => {
    const master = await readMaster();
    const parsed = validateEntry(raw, master.activities, todayJakarta());
    if (!parsed.ok) return parsed;
    const result = await createManualEntry(user, parsed.value);
    if (!result.ok) return result;
    refresh();
    return { ok: true as const };
  });
}

export async function updateEntryAction(id: string, raw: unknown): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof id !== "string" || !id) return failure("Pekerjaan tidak valid.");
  return guarded(async () => {
    const master = await readMaster();
    const parsed = validateEntry(raw, master.activities, todayJakarta());
    if (!parsed.ok) return parsed;
    const result = await updateEntry(user, id, parsed.value);
    if (!result.ok) return result;
    refresh();
    return { ok: true as const };
  });
}

export async function deleteEntryAction(id: string, reason: string): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof id !== "string" || typeof reason !== "string") return failure("Data tidak valid.");
  return guarded(async () => {
    const result = await deleteEntry(user, id, reason.slice(0, 300));
    if (!result.ok) return result;
    refresh();
    return { ok: true as const };
  });
}

export async function addEvidenceLinkAction(id: string, link: string): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof id !== "string" || typeof link !== "string") return failure("Data tidak valid.");
  return guarded(async () => {
    const result = await appendEvidenceLink(user, id, link);
    if (!result.ok) return result;
    refresh();
    return { ok: true as const };
  });
}

// ── To Do ─────────────────────────────────────────────────────────────────

export async function addTodoAction(raw: unknown): Promise<ActionResult> {
  const user = await requireUser();
  return guarded(async () => {
    const master = await readMaster();
    const parsed = validateTodo(raw, master.activities, todayJakarta());
    if (!parsed.ok) return parsed;
    await createTodo(user, parsed.value);
    refresh();
    return { ok: true as const };
  });
}

export async function cancelTodoAction(id: string): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof id !== "string") return failure("Data tidak valid.");
  return guarded(async () => {
    const result = await cancelTodo(user, id);
    if (!result.ok) return failure(result.error);
    refresh();
    return { ok: true as const };
  });
}

// ── Pengaturan (managers only) ────────────────────────────────────────────

function adminResult(result: AdminResult): ActionResult {
  if (!result.ok) return failure(result.error, result.field);
  refresh();
  return { ok: true };
}

export async function savePersonAction(raw: {
  existing?: string;
  name: string;
  jabatan: string;
  hoursPerDay: number;
  role: string;
  active: boolean;
}): Promise<ActionResult> {
  const user = await requireAdmin();
  if (!(raw.role in ROLE_LABEL)) return failure("Peran tidak valid.", "role");
  return guarded(async () =>
    adminResult(
      await savePerson(user.name, {
        existing: typeof raw.existing === "string" && raw.existing ? raw.existing : undefined,
        name: String(raw.name ?? ""),
        jabatan: String(raw.jabatan ?? ""),
        hoursPerDay: Number(raw.hoursPerDay),
        role: raw.role as Role,
        active: raw.active === true,
      }),
    ),
  );
}

export async function resetPinAction(target: string, pin: string): Promise<ActionResult> {
  const user = await requireAdmin();
  if (typeof target !== "string" || typeof pin !== "string") return failure("Data tidak valid.");
  return guarded(async () => {
    const master = await readMaster();
    const person = master.people.find((p) => p.name === target);
    if (!person) return failure("Pegawai tidak ditemukan.");
    if (!person.role) return failure("Simpan peran pegawai ini dulu sebelum mengatur kata sandi.");
    // Another manager's PIN is theirs alone; resetting it would be a way to become them.
    if (isManager(person.role) && person.name !== user.name) {
      return failure("Kata sandi Division Head / Admin Analyst hanya bisa diganti oleh pemiliknya sendiri.");
    }
    // A PIN someone else chose must be replaced by the owner at first login.
    const result = await setPin(user.name, target, pin, person.name !== user.name);
    if (!result.ok) return failure(result.error);
    refresh();
    return { ok: true as const };
  });
}

export async function saveActivityAction(raw: {
  existing?: string;
  name: string;
  code: string;
  group: string;
  description: string;
  frequency: string;
}): Promise<ActionResult> {
  const user = await requireAdmin();
  return guarded(async () =>
    adminResult(
      await saveActivity(user.name, {
        existing: typeof raw.existing === "string" && raw.existing ? raw.existing : undefined,
        name: String(raw.name ?? ""),
        code: String(raw.code ?? ""),
        group: String(raw.group ?? ""),
        description: String(raw.description ?? ""),
        frequency: String(raw.frequency ?? ""),
      }),
    ),
  );
}

export async function deleteActivityAction(name: string): Promise<ActionResult> {
  const user = await requireAdmin();
  return guarded(async () => adminResult(await deleteActivity(user.name, String(name))));
}

export async function addHolidayAction(raw: { date: string; name: string; kind: string }): Promise<ActionResult> {
  const user = await requireAdmin();
  return guarded(async () =>
    adminResult(await addHoliday(user.name, { date: String(raw.date), name: String(raw.name), kind: String(raw.kind) })),
  );
}

export async function deleteHolidayAction(date: string): Promise<ActionResult> {
  const user = await requireAdmin();
  return guarded(async () => adminResult(await deleteHoliday(user.name, String(date))));
}
