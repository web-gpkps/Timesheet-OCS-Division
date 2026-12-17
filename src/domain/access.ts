import type { Person, Role, SessionUser } from "./types";

/** Division Head and Admin Analyst may VIEW everyone's work (Rekap, Riwayat, laporan). */
export const isManager = (role: Role): boolean => role === "head" || role === "admin";

/**
 * Hak LIHAT seluruh tim. Akun uji (lihat `domain/test-account`) ikut, tetapi hak ubahnya tetap seperti Analyst biasa:
 * semua pemeriksaan hak ubah memakai `role`, yang untuk akun uji selalu "analyst".
 */
export const isManagerUser = (user: Pick<SessionUser, "role" | "test">): boolean => isManager(user.role) || user.test === true;

/** Data akun uji hanya terlihat oleh akun uji itu sendiri dan Admin Analyst. */
export const canSeeTestData = (user: Pick<SessionUser, "role" | "test">): boolean => user.test === true || user.role === "admin";

/** Hanya Admin Analyst yang boleh mengubah data orang lain, mengelola akun/kata sandi, pegawai, kegiatan, dan libur. Division Head hanya melihat. */
export const isAdmin = (role: Role): boolean => role === "admin";

export const canPauseWithoutNote = (user: Pick<SessionUser, "name" | "test">): boolean =>
  user.test !== true && (user.name === "Agatha Tri Daryanti" || user.name === "Melisa Zahara");

/** Akun yang boleh mengosongkan "Alasan" pada Koreksi pekerjaan dan Isi pekerjaan terlewat: sama dengan jeda tanpa catatan (Agatha dan Melisa). */
export const canSkipReason = canPauseWithoutNote;

/**
 * Whose work this viewer may see.
 *  - managers: everyone;
 *  - analysts: themselves and fellow analysts (the Admin Analyst included),
 *    never the Division Head.
 */
export function visiblePeople(viewer: SessionUser, people: readonly Person[]): Person[] {
  const named = people.filter((p) => p.name !== "");
  if (isManagerUser(viewer)) return named;
  return named.filter(
    (p) => p.name === viewer.name || p.role === "analyst" || p.role === "admin",
  );
}

export const canSee = (
  viewer: SessionUser,
  people: readonly Person[],
  name: string,
): boolean => visiblePeople(viewer, people).some((p) => p.name === name);

/** Only your own entries, unless you are the Admin Analyst. */
export const canEditEntryOf = (viewer: SessionUser, ownerName: string): boolean =>
  isAdmin(viewer.role) || viewer.name === ownerName;

export function roleFromLabel(label: string): Role | null {
  const text = label.trim().toLowerCase();
  if (text === "division head" || text === "head") return "head";
  if (text === "admin analyst" || text === "admin") return "admin";
  if (text === "analyst") return "analyst";
  return null;
}
