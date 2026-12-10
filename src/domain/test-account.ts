import type { Person } from "./types";

/**
 * Akun uji untuk menjelajahi fitur. Ia sengaja BUKAN pegawai: tidak ada di tab Pegawai dan tidak pernah masuk `master.people`,
 * jadi tidak ikut hitungan ABK, laporan, ekspor, daftar pegawai, maupun Pengaturan. Datanya tersimpan di tab yang sama dengan
 * data asli, ditandai lewat nama ini, dan hanya terlihat oleh akun uji sendiri dan Admin Analyst.
 */
export const TEST_ACCOUNT_NAME = "Admin Testing";

export const isTestName = (name: string): boolean => name.trim().toLowerCase() === TEST_ACCOUNT_NAME.toLowerCase();

/** Entri atau to-do milik akun uji. */
export const isTestOwned = (item: { name: string }): boolean => isTestName(item.name);

/** Tanpa baris Pegawai: dipakai hanya agar tampilan yang menyertakan data uji punya jabatan untuk namanya. */
export const testPerson = (account: Person): Person => ({ ...account, jabatan: "Admin Testing" });
