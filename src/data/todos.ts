import "server-only";

import { randomBytes } from "node:crypto";
import { cache } from "react";
import type { SessionUser, Todo, TodoStatus } from "@/domain/types";
import { isTestName } from "@/domain/test-account";
import { findOpenDuplicate } from "@/domain/todo-dup";
import type { TodoInput } from "@/domain/validate";
import { getTransport } from "@/sheets";
import { TAB } from "@/sheets/config";
import { PAGE_READ, type CellValue, type ReadOptions } from "@/sheets/transport";
import { logAction, stamp } from "./log";

const RANGE = `'${TAB.todo}'!A2:H`;
const STATUSES: readonly TodoStatus[] = ["Belum", "Berjalan", "Selesai", "Batal"];

const text = (v: CellValue | undefined): string => (v === undefined ? "" : String(v).trim());

interface Positioned {
  todo: Todo;
  row: number;
}

async function load(options?: ReadOptions): Promise<Positioned[]> {
  const rows = await getTransport().readRange(RANGE, options);
  const out: Positioned[] = [];
  rows.forEach((cells, index) => {
    const id = text(cells[0]);
    if (!id) return;
    const status = text(cells[5]) as TodoStatus;
    out.push({
      row: index + 2,
      todo: {
        id,
        date: text(cells[1]),
        name: text(cells[2]),
        activity: text(cells[3]),
        description: text(cells[4]),
        status: STATUSES.includes(status) ? status : "Belum",
        entryId: text(cells[6]),
        createdAt: text(cells[7]),
      },
    });
  });
  return out;
}

export const readTodosAll = cache(async (): Promise<Todo[]> => (await load(PAGE_READ)).map((p) => p.todo));

/** Tanpa to-do akun uji (lihat `domain/test-account`); halaman yang boleh menampilkannya memakai `readTodosAll`. */
export const readTodos = cache(async (): Promise<Todo[]> => (await readTodosAll()).filter((t) => !isTestName(t.name)));

/** Menghapus semua to-do akun uji (sel dikosongkan). Dikembalikan: jumlahnya. */
export async function purgeTestTodos(): Promise<number> {
  const mine = (await load()).filter((p) => isTestName(p.todo.name));
  if (mine.length === 0) return 0;
  await getTransport().clearRanges(mine.map((p) => `'${TAB.todo}'!A${p.row}:H${p.row}`));
  return mine.length;
}

/** Fresh read, for decisions that delete data (never the cached `readTodos`). */
export async function readTodosFresh(): Promise<Todo[]> {
  return (await load()).map((p) => p.todo);
}

const newId = (): string => `t${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;

/**
 * Bila rencana terbuka yang sama (kegiatan dan uraian) sudah ada, tidak dibuat lagi: yang lama dikembalikan dengan `existing: true`
 * (kegiatan yang sama dikerjakan lagi tidak boleh menumpuk jadi rencana kembar di daftar).
 */
export async function createTodo(
  user: SessionUser,
  input: TodoInput,
): Promise<{ ok: true; id: string; existing: boolean; date: string }> {
  const dup = findOpenDuplicate((await load()).map((p) => p.todo), user.name, input);
  if (dup) return { ok: true, id: dup.id, existing: true, date: dup.date };
  const id = newId();
  await getTransport().appendRows(TAB.todo, [
    [id, input.date, user.name, input.activity, input.description, "Belum", "", stamp()],
  ]);
  await logAction(user.name, "Rencana", id, `${input.date} ${input.activity} — ${input.description}`);
  return { ok: true, id, existing: false, date: input.date };
}

async function setStatus(row: number, status: TodoStatus, entryId: string): Promise<void> {
  await getTransport().writeRanges([
    { range: `'${TAB.todo}'!F${row}:G${row}`, values: [[status, entryId]] },
  ]);
}

export async function cancelTodo(
  user: SessionUser,
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const found = (await load()).find((p) => p.todo.id === id);
  if (!found) return { ok: false, error: "Rencana tidak ditemukan." };
  if (found.todo.name !== user.name) return { ok: false, error: "Anda hanya bisa membatalkan rencana sendiri." };
  if (found.todo.status === "Berjalan") return { ok: false, error: "Rencana ini sedang dikerjakan." };
  await setStatus(found.row, "Batal", found.todo.entryId);
  await logAction(user.name, "Batal rencana", id, found.todo.description);
  return { ok: true };
}

/** Called under the entries write lock when Mulai is pressed on a planned item. */
export async function markTodoRunning(
  todoId: string,
  owner: string,
  entryId: string,
  early?: Promise<Positioned[]>,
): Promise<void> {
  const found = (await (early ?? load())).find((p) => p.todo.id === todoId && p.todo.name === owner);
  if (found && (found.todo.status === "Belum" || found.todo.status === "Berjalan")) {
    await setStatus(found.row, "Berjalan", entryId);
  }
}

/**
 * Baca segar daftar rencana lebih awal, bersamaan dengan baca entri (satu `batchGet`), supaya
 * `markTodoDone` tidak menambah satu putaran baca sesudah menulis. Galatnya muncul di pemakai
 * yang menunggunya; bila tidak dipakai (jalur gagal), tidak menjadi galat tak tertangani.
 */
export function loadTodosEarly(): Promise<Positioned[]> {
  const early = load();
  early.catch(() => undefined);
  return early;
}

export async function markTodoDone(entryId: string, early?: Promise<Positioned[]>): Promise<void> {
  const found = (await (early ?? load())).find((p) => p.todo.entryId === entryId);
  if (found) await setStatus(found.row, "Selesai", entryId);
}

/**
 * Judul (kegiatan) atau keterangan (uraian) pekerjaan diubah lewat Edit, Koreksi, atau dialog Akhiri: rencana yang terkait
 * entrinya ikut berubah, supaya panel Sedang dikerjakan dan Rencana Kerja Diluar Agenda selalu satu cerita.
 */
export async function syncTodoText(
  entryId: string,
  activity: string,
  description: string,
  early?: Promise<Positioned[]>,
): Promise<void> {
  const found = (await (early ?? load())).find((p) => p.todo.entryId === entryId);
  if (!found || found.todo.status === "Batal") return;
  if (found.todo.activity === activity && found.todo.description === description) return;
  await getTransport().writeRanges([
    { range: `'${TAB.todo}'!D${found.row}:E${found.row}`, values: [[activity, description]] },
  ]);
}

/**
 * Mulai langsung dari form: pekerjaan itu ikut masuk Rencana Kerja Diluar Agenda sebagai rencana Berjalan yang terkait entrinya
 * (Selesai saat pekerjaan selesai, kembali Belum bila ditunda). Bila rencana terbuka dengan kegiatan dan uraian yang sama sudah ada,
 * rencana itu yang dipakai supaya tidak ganda. Dipanggil di bawah kunci tulis entri.
 */
export async function adoptRunningTodo(
  owner: string,
  date: string,
  activity: string,
  description: string,
  entryId: string,
  early?: Promise<Positioned[]>,
): Promise<void> {
  const existing = (await (early ?? load())).find(
    (p) =>
      p.todo.name === owner && p.todo.activity === activity && p.todo.description === description &&
      p.todo.status === "Belum",
  );
  if (existing) {
    await setStatus(existing.row, "Berjalan", entryId);
    return;
  }
  const id = newId();
  await getTransport().appendRows(TAB.todo, [[id, date, owner, activity, description, "Berjalan", entryId, stamp()]]);
  await logAction(owner, "Rencana", id, `${date} ${activity} — ${description} (dari Mulai pekerjaan)`);
}

/** Pekerjaan berjalan melewati tengah malam dan disambung sesi baru: rencana yang menaunginya ikut menunjuk sesi baru itu. */
export async function repointRunningTodo(oldEntryId: string, newEntryId: string): Promise<void> {
  const found = (await load()).find((p) => p.todo.entryId === oldEntryId && p.todo.status === "Berjalan");
  if (found) await setStatus(found.row, "Berjalan", newEntryId);
}

/** Work paused or its entry removed: the plan goes back on the list so it can be restarted. */
export async function markTodoOpen(entryId: string, early?: Promise<Positioned[]>): Promise<boolean> {
  const found = (await (early ?? load())).find((p) => p.todo.entryId === entryId);
  if (found && found.todo.status !== "Batal") await setStatus(found.row, "Belum", "");
  return found !== undefined;
}

/**
 * Pekerjaan yang diputuskan Tertunda tidak boleh hilang keesokan harinya: bila belum punya rencana yang menaunginya,
 * dibuatkan rencana (To Do) berstatus Belum. Rencana Belum dari hari sebelumnya tetap tampil sampai selesai atau dibatalkan.
 * Tidak membuat ganda bila rencana terbuka dengan kegiatan dan uraian yang sama sudah ada.
 */
export async function ensureCarryOverTodo(owner: string, date: string, activity: string, description: string): Promise<void> {
  const open = (await load()).some(
    (p) =>
      p.todo.name === owner && p.todo.activity === activity && p.todo.description === description &&
      (p.todo.status === "Belum" || p.todo.status === "Berjalan"),
  );
  if (open) return;
  const id = newId();
  await getTransport().appendRows(TAB.todo, [[id, date, owner, activity, description, "Belum", "", stamp()]]);
  await logAction(owner, "Rencana", id, `${date} ${activity} — ${description} (Tertunda, dilanjutkan)`);
}
