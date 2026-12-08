/**
 * HP saja: setelah pekerjaan dimulai dari daftar yang letaknya jauh di bawah (Agenda kerja, Teruskan di Pekerjaan hari ini),
 * layar digeser ke atas supaya pengguna langsung melihat panel "Sedang dikerjakan". Di layar lebar tidak melakukan apa pun
 * (daftar dan timer sudah terlihat bersama), jadi tampilan web tidak berubah.
 */
export function scrollToTimerOnPhone(): void {
  if (typeof window === "undefined") return;
  if (!window.matchMedia("(max-width: 640px)").matches) return;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
}
