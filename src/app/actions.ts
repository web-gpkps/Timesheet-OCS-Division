"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  login,
  saveAccount,
  setPin,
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
  addProgress,
  appendEvidenceLink,
  attachProgressEvidence,
  createLeaveEntries,
  continueAcrossMidnight,
  createManualEntry,
  deleteEntry,
  deleteProgress,
  editProgress,
  findRunningEntry,
  finishEntry,
  purgeTestEntries,
  readEntriesAll,
  readEntriesFresh,
  editEntryText,
  startEntry,
  updateEntry,
} from "@/data/entries";
import { authorizeAgenda, createAgenda, resetAgenda, setAgendaStatus } from "@/data/jadwal";
import { readMaster } from "@/data/master";
import { setRutinDone } from "@/data/rutin";
import { completeSourceOfEntry } from "@/data/selesai-otomatis";
import { carryOverTertunda } from "@/data/tertunda";
import { cancelTodo, createTodo, purgeTestTodos, readTodosFresh } from "@/data/todos";
import { validateProgress } from "@/domain/progress";
import { validateLeave } from "@/domain/leave";
import { AGENDA_STATUSES, type AgendaStatus } from "@/domain/jadwal";
import { canPauseWithoutNote, canSkipReason, isManager } from "@/domain/access";
import { ROLE_LABEL, type Role } from "@/domain/types";
import { TEST_ACCOUNT_NAME } from "@/domain/test-account";
import {
  validateEntry,
  validateFinish,
  validateAgenda,
  validateStart,
  validateTodo,
  type FieldErrors,
} from "@/domain/validate";
import { requireAdmin, requireUser } from "@/lib/auth";
import { PIN_PATTERN } from "@/lib/pin";
import { supabaseSession } from "@/lib/supabase";
import { isSupabaseTransport } from "@/sheets";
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
    return failure("Gagal menyimpan ke Database. Coba lagi sebentar lagi; jika berulang, hubungi admin.");
  }
}

// ── Session ───────────────────────────────────────────────────────────────

export async function loginAction(name: string, pin: string): Promise<ActionResult> {
  if (typeof name !== "string" || typeof pin !== "string") return failure("Data tidak valid.");
  return guarded(async () => {
    const result = await login(name, pin);
    // `kunci`: sisa detik penguncian, dipakai layar Masuk untuk pop up hitung mundur.
    if (!result.ok) return { ok: false, errors: { form: result.error, ...(result.lockSeconds ? { kunci: String(result.lockSeconds) } : {}) } };
    // Mode Supabase: sesi sudah dipasang oleh Supabase Auth saat masuk.
    if (!isSupabaseTransport()) (await cookies()).set(SESSION_COOKIE, createSessionToken(result.user.name), {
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
  if (isSupabaseTransport()) await (await supabaseSession()).auth.signOut();
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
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
    const parsed = validateFinish(raw, canPauseWithoutNote(user));
    if (!parsed.ok) return parsed;
    // Uraian asli dibaca sebelum menutup (dialog Selesai boleh mengubahnya) untuk mencocokkan agenda/rutin asalnya.
    const status = parsed.value.status;
    const before = status === "Selesai" || status === "Tertunda" ? (await readEntriesAll()).find((e) => e.id === id) : undefined;
    const result = await finishEntry(user, id, parsed.value);
    if (!result.ok) return result;
    if (result.value) await carryOverTertunda(id);
    if (before) await completeSourceOfEntry(user, before, status === "Tertunda" ? "Tertunda" : "Selesai");
    refresh();
    return { ok: true as const };
  });
}

/**
 * "Teruskan" pada pekerjaan Tertunda atau "Lanjutkan task" (di dialog Koreksi) pada pekerjaan Selesai milik sendiri: membuka timer baru dengan kegiatan dan uraian yang sama. Bila ada rencana
 * (To Do) terbuka yang sama, rencana itu dipakai (ditandai Berjalan, lalu Selesai saat pekerjaan selesai) supaya tidak tersisa
 * ganda. Agenda dan rutin asalnya ikut selesai otomatis lewat pencocokan uraian saat timer diakhiri Selesai.
 */
export async function continueEntryAction(id: string): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof id !== "string" || !id) return failure("Pekerjaan tidak valid.");
  return guarded(async () => {
    const [master, entries, todos] = await Promise.all([readMaster(), readEntriesFresh(), readTodosFresh()]);
    const entry = entries.find((e) => e.id === id);
    if (!entry) return failure("Pekerjaan tidak ditemukan.");
    if (entry.name !== user.name) return failure("Hanya pemilik pekerjaan yang bisa meneruskannya.");
    if ((entry.status !== "Tertunda" && entry.status !== "Selesai") || entry.endSecs === null) return failure("Hanya pekerjaan Selesai atau Tertunda yang bisa dilanjutkan.");
    const plan = todos.find(
      (t) =>
        t.name === user.name &&
        (t.status === "Belum" || t.status === "Berjalan") &&
        t.activity === entry.activity &&
        t.description === entry.description,
    );
    const parsed = validateStart({ activity: entry.activity, description: entry.description, todoId: plan?.id }, master.activities);
    if (!parsed.ok) return parsed;
    const result = await startEntry(user, { ...parsed.value, continuedFrom: entry.id });
    if (!result.ok) return result;
    refresh();
    return { ok: true as const };
  });
}

/**
 * Pekerjaan masih berjalan setelah lewat jam 12 malam dan pegawainya menjawab "masih dikerjakan": sesi disambung ke hari ini
 * (lihat `continueAcrossMidnight`). Jawaban lain, lupa diakhiri, memakai Koreksi untuk mengisi jam selesai yang sebenarnya.
 */
export async function continueAcrossMidnightAction(id: string): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof id !== "string" || !id) return failure("Pekerjaan tidak valid.");
  return guarded(async () => {
    const result = await continueAcrossMidnight(user, id);
    if (!result.ok) return result;
    refresh();
    return { ok: true as const };
  });
}

// ── Work: detail progress ─────────────────────────────────────────────────

export async function addProgressAction(id: string, raw: unknown): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof id !== "string" || !id) return failure("Pekerjaan tidak valid.");
  return guarded(async () => {
    const parsed = validateProgress(raw);
    if (!parsed.ok) return parsed;
    const result = await addProgress(user, id, parsed.value);
    if (!result.ok) return result;
    refresh();
    return { ok: true as const };
  });
}

export async function editProgressAction(id: string, at: string, raw: unknown): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof id !== "string" || !id || typeof at !== "string") return failure("Data tidak valid.");
  return guarded(async () => {
    const parsed = validateProgress(raw);
    if (!parsed.ok) return parsed;
    const result = await editProgress(user, id, at, parsed.value);
    if (!result.ok) return result;
    refresh();
    return { ok: true as const };
  });
}

/** Evidence berupa link untuk satu update: masuk ke Bukti pekerjaan dulu, lalu ditautkan ke update itu. */
export async function addProgressLinkAction(id: string, at: string, link: string): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof id !== "string" || typeof at !== "string" || typeof link !== "string") return failure("Data tidak valid.");
  return guarded(async () => {
    const saved = await appendEvidenceLink(user, id, link.slice(0, 2000));
    if (!saved.ok) return saved;
    const attached = await attachProgressEvidence(user, id, at, saved.value);
    if (!attached.ok) return attached;
    refresh();
    return { ok: true as const };
  });
}

/** Dipakai setelah upload file ke Drive selesai (link-nya sudah masuk Bukti lewat rute upload). */
export async function attachProgressEvidenceAction(id: string, at: string, url: string): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof id !== "string" || typeof at !== "string" || typeof url !== "string") return failure("Data tidak valid.");
  return guarded(async () => {
    const attached = await attachProgressEvidence(user, id, at, url.slice(0, 2000));
    if (!attached.ok) return attached;
    refresh();
    return { ok: true as const };
  });
}

export async function deleteProgressAction(id: string, at: string): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof id !== "string" || !id || typeof at !== "string") return failure("Data tidak valid.");
  return guarded(async () => {
    const result = await deleteProgress(user, id, at);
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
    const parsed = validateEntry(raw, master.activities, todayJakarta(), canSkipReason(user));
    if (!parsed.ok) return parsed;
    const result = await createManualEntry(user, parsed.value);
    if (!result.ok) return result;
    if (parsed.value.status === "Tertunda") await carryOverTertunda(result.value);
    refresh();
    return { ok: true as const };
  });
}

/** Menu "Tidak masuk": tandai sakit/cuti/izin untuk hari ini dan hari-hari sebelumnya. Hari itu tidak dihitung sebagai hari kosong. */
export async function leaveAction(raw: unknown): Promise<ActionResult> {
  const user = await requireUser();
  return guarded(async () => {
    const parsed = validateLeave(raw, todayJakarta());
    if (!parsed.ok) return parsed;
    const master = await readMaster();
    const activity = master.activities.find((a) => a.group.startsWith("0"));
    if (!activity) return failure("Kegiatan \"Cuti / izin / sakit\" belum ada di daftar Kegiatan. Hubungi admin.");
    const result = await createLeaveEntries(user, { ...parsed.value, activity: activity.name, holidays: new Set(master.holidays.map((h) => h.date)) });
    if (!result.ok) return result;
    if (result.value === 0) return failure("Semua hari kerja pada rentang itu sudah ditandai atau hari libur. Tidak ada yang perlu ditambah.", "from");
    refresh();
    return { ok: true as const };
  });
}

export async function updateEntryAction(id: string, raw: unknown): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof id !== "string" || !id) return failure("Pekerjaan tidak valid.");
  return guarded(async () => {
    const master = await readMaster();
    const parsed = validateEntry(raw, master.activities, todayJakarta(), canSkipReason(user));
    if (!parsed.ok) return parsed;
    const result = await updateEntry(user, id, parsed.value);
    if (!result.ok) return result;
    if (result.value) await carryOverTertunda(id);
    refresh();
    return { ok: true as const };
  });
}

/** Edit judul (kegiatan) dan keterangan (uraian) satu pekerjaan, tanpa mengubah jam atau status. */
export async function editEntryTextAction(id: string, raw: unknown): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof id !== "string" || !id) return failure("Pekerjaan tidak valid.");
  return guarded(async () => {
    const master = await readMaster();
    const parsed = validateStart(raw, master.activities);
    if (!parsed.ok) return parsed;
    const result = await editEntryText(user, id, { activity: parsed.value.activity, description: parsed.value.description });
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
    const created = await createTodo(user, parsed.value);
    if (created.existing) {
      return failure(`Rencana yang sama sudah ada di daftar (${created.date}). Tidak dibuat ganda; gunakan Mulai pada rencana itu.`, "description");
    }
    refresh();
    return { ok: true as const };
  });
}

/**
 * "Mulai" di dialog Tambah rencana: rencana disimpan lalu langsung dijalankan (timer berjalan, rencana berstatus Berjalan).
 * Hanya untuk rencana hari ini. Bila timer gagal dimulai (mis. masih ada pekerjaan berjalan), rencananya tetap tersimpan.
 */
export async function addAndStartTodoAction(raw: unknown): Promise<ActionResult> {
  const user = await requireUser();
  return guarded(async () => {
    const master = await readMaster();
    const today = todayJakarta();
    const parsed = validateTodo(raw, master.activities, today);
    if (!parsed.ok) return parsed;
    if (parsed.value.date !== today) return failure("Mulai hanya untuk rencana hari ini. Ubah tanggal ke hari ini, atau pilih Simpan rencana.", "date");
    const created = await createTodo(user, parsed.value);
    const start = validateStart({ activity: parsed.value.activity, description: parsed.value.description, todoId: created.id }, master.activities);
    const result = start.ok ? await startEntry(user, start.value) : start;
    refresh();
    if (!result.ok) {
      const why = Object.values(result.errors)[0] ?? "Pekerjaan belum bisa dimulai.";
      return failure(`Rencana sudah tersimpan, tetapi belum dimulai: ${why}`);
    }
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

// ── Agenda (tab Jadwal) ───────────────────────────────────────────────────

/** Hanya Admin: menambah agenda bertanggal yang masuk Hari ini / Minggu ini / Bulan ini / Mendatang menurut tanggalnya. */
export async function addAgendaAction(raw: unknown): Promise<ActionResult> {
  const user = await requireAdmin();
  return guarded(async () => {
    const master = await readMaster();
    const parsed = validateAgenda(raw, master.activities, master.people.filter((p) => p.active).map((p) => p.name), todayJakarta());
    if (!parsed.ok) return parsed;
    const created = await createAgenda(user, parsed.value);
    if (!created.ok) return failure(created.error);
    refresh();
    return { ok: true as const };
  });
}

export async function agendaStatusAction(id: string, status: string, link?: string): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof id !== "string" || typeof status !== "string") return failure("Data tidak valid.");
  if (!AGENDA_STATUSES.includes(status as AgendaStatus)) return failure("Status tidak valid.");
  const evidence = typeof link === "string" ? link.trim() : "";
  if (evidence && !/^https?:\/\/\S+$/i.test(evidence)) return failure("Link bukti harus diawali http:// atau https://.", "link");
  return guarded(async () => {
    // Menunda/menyelesaikan agenda yang timernya sedang jalan: timer ikut ditutup, supaya Sedang dikerjakan,
    // Pekerjaan hari ini, dan Agenda kerja selalu satu cerita.
    if (status === "Tunda" || status === "Selesai") {
      const auth = await authorizeAgenda(user, id);
      if (!auth.ok) return failure(auth.error);
      const running = await findRunningEntry(user.name, auth.agenda.title.slice(0, 500));
      if (running) {
        const closed = await finishEntry(user, running.id, {
          status: status === "Tunda" ? "Tertunda" : "Selesai",
          note: status === "Tunda" ? "Agenda ditunda" : "Agenda diselesaikan",
        });
        if (!closed.ok) return closed;
      }
    }
    const result = await setAgendaStatus(user, id, status as AgendaStatus, { link: evidence.slice(0, 2000) || undefined });
    if (!result.ok) return failure(result.error);
    refresh();
    return { ok: true as const };
  });
}

/** Salah pencet Mulai/Selesai/Tunda: agenda kembali Belum (timer berjalan dari agenda ini ikut dibatalkan). */
export async function agendaResetAction(id: string): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof id !== "string") return failure("Data tidak valid.");
  return guarded(async () => {
    const result = await resetAgenda(user, id);
    if (!result.ok) return failure(result.error);
    refresh();
    return { ok: true as const };
  });
}

/** Centang atau batalkan centang rutin Harian/Mingguan milik sendiri untuk periode berjalan (hari ini / pekan ini). */
export async function rutinDoneAction(code: string, done: boolean): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof code !== "string" || !code || code.length > 20 || typeof done !== "boolean") return failure("Data tidak valid.");
  return guarded(async () => {
    const result = await setRutinDone(user, code, done);
    if (!result.ok) return failure(result.error);
    refresh();
    return { ok: true as const };
  });
}

/** Mulai pekerjaan dari sebuah agenda: membuka entri berjam di Input Harian dan menandai agenda Berjalan. */
export async function agendaStartAction(id: string): Promise<ActionResult> {
  const user = await requireUser();
  if (typeof id !== "string") return failure("Data tidak valid.");
  return guarded(async () => {
    const auth = await authorizeAgenda(user, id);
    if (!auth.ok) return failure(auth.error);
    const master = await readMaster();
    const activity = master.activities.find((a) => a.code === auth.agenda.code);
    if (!activity) return failure(`Kegiatan berkode ${auth.agenda.code || "-"} tidak ada di tab Kegiatan.`);
    const parsed = validateStart({ activity: activity.name, description: auth.agenda.title.slice(0, 500) }, master.activities);
    if (!parsed.ok) return parsed;
    const started = await startEntry(user, parsed.value);
    if (!started.ok) return started;
    if (auth.agenda.status === "Belum" || auth.agenda.status === "Tunda") {
      await setAgendaStatus(user, id, "Berjalan");
    }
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
    // Hanya admin yang mengganti kata sandi (tidak ada ganti mandiri); setiap penggantian tercatat di Log Aktivitas.
    const result = await setPin(user.name, target, pin);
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

// ── Akun uji (lihat domain/test-account): hanya Admin Analyst asli yang mengelolanya ─────────────────────────────

/** Membuat akun uji (peran tersimpan: Analyst). Kata sandinya diatur terpisah oleh admin; tanpa itu akun belum bisa masuk. */
export async function createTestAccountAction(): Promise<ActionResult> {
  const user = await requireAdmin();
  return guarded(async () => {
    const master = await readMaster();
    if (master.testAccount) return failure("Akun uji sudah ada.");
    await saveAccount(user.name, TEST_ACCOUNT_NAME, "analyst", true);
    refresh();
    return { ok: true as const };
  });
}

export async function setTestAccountActiveAction(active: boolean): Promise<ActionResult> {
  const user = await requireAdmin();
  return guarded(async () => {
    if (!(await readMaster()).testAccount) return failure("Buat akun uji dulu.");
    await saveAccount(user.name, TEST_ACCOUNT_NAME, "analyst", active === true);
    refresh();
    return { ok: true as const };
  });
}

export async function setTestAccountPinAction(pin: string): Promise<ActionResult> {
  const user = await requireAdmin();
  if (typeof pin !== "string") return failure("Data tidak valid.");
  return guarded(async () => {
    if (!(await readMaster()).testAccount) return failure("Buat akun uji dulu.");
    const result = await setPin(user.name, TEST_ACCOUNT_NAME, pin);
    if (!result.ok) return failure(result.error);
    refresh();
    return { ok: true as const };
  });
}

/** Menghapus seluruh pekerjaan dan rencana milik akun uji. Data pegawai asli tidak disentuh. */
export async function clearTestDataAction(): Promise<ActionResult> {
  const user = await requireAdmin();
  return guarded(async () => {
    await purgeTestEntries(user.name);
    await purgeTestTodos();
    refresh();
    return { ok: true as const };
  });
}
