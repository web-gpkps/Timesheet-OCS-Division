/** Kegiatan penampung untuk rencana/pekerjaan di luar agenda yang judulnya diketik langsung (tidak ada di daftar Kegiatan). */
export const ADHOC_DEFAULT_ACTIVITY = "Agenda Lainnya";

/**
 * Kegiatan yang dipakai di kolom "Pilihan kegiatan" (Input Harian) untuk judul yang diketik sendiri: "Agenda Lainnya" di kelompok
 * "Di luar rencana kerja". Bila belum ada di daftar, jatuh ke "Rapat / koordinasi lain" (X04), lalu kegiatan pertama kelompok itu.
 */
export function adhocHolder(activities: readonly { name: string; code: string; group: string }[]): string {
  const adhoc = activities.filter((a) => a.group.startsWith("9"));
  return (adhoc.find((a) => a.name === ADHOC_DEFAULT_ACTIVITY) ?? adhoc.find((a) => a.code === "X04") ?? adhoc[0])?.name ?? "";
}
