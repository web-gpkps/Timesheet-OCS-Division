import type { Todo } from "./types";

const norm = (s: string): string => s.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Rencana yang masih terbuka (Belum/Berjalan) milik orang yang sama dengan kegiatan dan uraian yang sama (tanpa membedakan
 * huruf besar/kecil atau spasi ganda) dan sudah tampil pada tanggal rencana baru (tanggalnya sama atau lebih awal).
 * Dipakai supaya "Tambah rencana" tidak membuat rencana kembar untuk pekerjaan yang sebenarnya sama.
 */
export function findOpenDuplicate(
  todos: readonly Todo[],
  owner: string,
  input: { date: string; activity: string; description: string },
): Todo | undefined {
  return todos.find(
    (t) =>
      t.name === owner &&
      (t.status === "Belum" || t.status === "Berjalan") &&
      t.date <= input.date &&
      norm(t.activity) === norm(input.activity) &&
      norm(t.description) === norm(input.description),
  );
}
