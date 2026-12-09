import "server-only";

import { isOpen, ownedBy, routinesFor, type Agenda } from "@/domain/jadwal";
import type { SessionUser } from "@/domain/types";
import { readAgenda, setAgendaStatus } from "./jadwal";
import { readMaster } from "./master";
import { setRutinDone } from "./rutin";

/**
 * Agenda dan kegiatan rutin tidak punya tombol Selesai sendiri: pengerjaannya harus lewat Mulai supaya jamnya tercatat.
 * Karena itu, saat timer pekerjaan yang dimulai dari agenda/rutin ditutup dengan status Selesai, agenda atau rutin
 * asalnya ikut ditandai selesai di sini. Pencocokan memakai uraian pekerjaan sebelum diubah di dialog Selesai
 * (agenda: sama dengan judul agenda, rutin: nama kegiatan + uraian bawaannya), sama seperti cara menutup/membatalkan timer agenda.
 * Status ikut disalin: Selesai menyelesaikan agenda (yang masih terbuka: Belum, Berjalan, atau Tunda) dan mencentang rutin;
 * Tertunda mengubah agenda yang sedang Berjalan menjadi Tunda, supaya daftar agenda tidak tetap "Berjalan" padahal timernya sudah berhenti.
 * Gagal di sini tidak boleh menggagalkan penyimpanan pekerjaannya.
 */
export async function completeSourceOfEntry(
  user: SessionUser,
  entry: { activity: string; description: string },
  status: "Selesai" | "Tertunda" = "Selesai",
): Promise<void> {
  try {
    const description = entry.description.trim();
    if (!description) return;
    const [master, agenda] = await Promise.all([readMaster(), readAgenda()]);
    const me = master.people.find((p) => p.name === user.name);
    const person = { name: user.name, jabatan: me?.jabatan ?? user.jabatan };

    // Agenda dengan judul yang sama. Admin yang menjalankan agenda orang lain: cukup bila hanya ada satu yang cocok.
    const same: Agenda[] = agenda.filter(
      (a) => (status === "Selesai" ? isOpen(a) : a.status === "Berjalan") && a.title.slice(0, 500).trim() === description,
    );
    const mine = same.filter((a) => ownedBy(a, person));
    const target = mine.length > 0 ? mine : user.role === "admin" && same.length === 1 ? same : [];
    for (const a of target) await setAgendaStatus(user, a.id, status === "Selesai" ? "Selesai" : "Tunda");
    if (status !== "Selesai") return;

    // Rutin harian/mingguan milik pengguna dengan nama kegiatan dan uraian yang sama.
    const routine = routinesFor(person, master.activities).find(
      (r) => r.name === entry.activity && r.description.trim() === description,
    );
    if (routine) await setRutinDone(user, routine.code, true);
  } catch (error) {
    console.error("Agenda/rutin asal pekerjaan gagal ditandai selesai", error);
  }
}
