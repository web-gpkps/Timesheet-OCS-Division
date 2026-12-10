import "server-only";

import { isOpen } from "@/domain/jadwal";
import { readEntriesAll } from "./entries";
import { readAgenda } from "./jadwal";
import { readMaster } from "./master";
import { ensureCarryOverTodo } from "./todos";

/**
 * Pekerjaan berstatus Tertunda tidak boleh hilang esok harinya. Yang berasal dari rencana (To Do) sudah dikembalikan ke
 * daftar oleh `markTodoOpen`; yang berasal dari agenda ikut menjadi Tunda di menu agenda (lihat `completeSourceOfEntry`); yang berasal dari kegiatan rutin
 * muncul lagi pada periodenya. Sisanya (pekerjaan mandiri) dibuatkan rencana lanjutan di sini supaya terus tampil
 * sampai diselesaikan atau dibatalkan. Gagal di sini tidak boleh menggagalkan penyimpanan pekerjaannya.
 */
export async function carryOverTertunda(entryId: string): Promise<void> {
  try {
    const entry = (await readEntriesAll()).find((e) => e.id === entryId);
    if (!entry || entry.status !== "Tertunda") return;
    const [master, agenda] = await Promise.all([readMaster(), readAgenda()]);
    const description = entry.description.trim();
    const fromRoutine = master.activities.some(
      (a) =>
        (a.frequency === "Harian" || a.frequency === "Mingguan") &&
        a.name === entry.activity &&
        (a.description || a.name).trim() === description,
    );
    const fromAgenda = agenda.some((a) => isOpen(a) && a.title.trim() === description);
    if (fromRoutine || fromAgenda) return;
    await ensureCarryOverTodo(entry.name, entry.date, entry.activity, entry.description);
  } catch (error) {
    console.error("Rencana lanjutan untuk pekerjaan Tertunda gagal dibuat", error);
  }
}
