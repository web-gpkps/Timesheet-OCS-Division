import type { ProgressUpdate } from "./progress";

export type Role = "head" | "admin" | "analyst";

export const ROLE_LABEL: Record<Role, string> = {
  head: "Division Head",
  admin: "Admin Analyst",
  analyst: "Analyst",
};

export type EntryStatus = "Selesai" | "Proses" | "Tertunda";
export const ENTRY_STATUSES: readonly EntryStatus[] = ["Selesai", "Proses", "Tertunda"];

export type EntryKind = "Rencana kerja" | "Di luar rencana" | "Tidak bekerja";
export type EntrySource = "timer" | "manual" | "koreksi" | "sheet";

/** A row of sheet `Pegawai`, joined with its login account from sheet `Akun`. */
export interface Person {
  name: string;
  jabatan: string;
  hoursPerDay: number;
  /** Null when the person has no account yet (cannot log in). */
  role: Role | null;
  active: boolean;
  hasPin: boolean;
  mustChangePin: boolean;
  /** 1-based sheet row in `Pegawai`. */
  row: number;
}

/** A row of sheet `Kegiatan`. */
export interface Activity {
  name: string;
  code: string;
  group: string;
  description: string;
  frequency: string;
  row: number;
}

export interface Holiday {
  date: string;
  name: string;
  kind: string;
  row: number;
}

/** One row of `Input Harian`: one piece of work. */
export interface Entry {
  id: string;
  /** 1-based sheet row. Only valid for the read it came from; never cached or sent back. */
  row: number;
  date: string;
  name: string;
  activity: string;
  description: string;
  /** Seconds since midnight WIB; null when empty. */
  startSecs: number | null;
  endSecs: number | null;
  /** Hours, two decimals; null while the work is still running. */
  hours: number | null;
  status: EntryStatus;
  links: string[];
  note: string;
  /** Real instants (ms since epoch) stamped by the server on Mulai / Selesai. */
  startedAt: number | null;
  endedAt: number | null;
  updatedAt: string;
  correctionReason: string;
  source: EntrySource;
  /** Id sesi sebelumnya bila baris ini lanjutan ("Teruskan" / "Lanjutkan task"); kosong bila bukan. */
  continuedFrom: string;
  /** Update progress dari kolom "Detail Progress", berurutan dari yang paling awal. */
  progress: ProgressUpdate[];
}

export interface EntryView extends Entry {
  /**
   * `hours` di tampilan ini adalah jam yang dikreditkan: sama dengan lama sebenarnya, kecuali pekerjaan yang jamnya
   * tumpang tindih dengan pekerjaan lain milik orang yang sama (multi task), yang dibagi rata agar tidak terhitung dua kali.
   * `realHours` selalu lama sebenarnya (jam selesai dikurangi jam mulai), dipakai untuk kolom Durasi.
   */
  realHours?: number | null;
  jabatan: string;
  code: string;
  group: string;
  kind: EntryKind;
  running: boolean;
  /** Sesi ini sudah punya lanjutan (lihat `domain/continuation`): tidak dihitung sebagai pekerjaan sendiri, jamnya tetap dihitung. */
  superseded?: boolean;
}

export type TodoStatus = "Belum" | "Berjalan" | "Selesai" | "Batal";

export interface Todo {
  id: string;
  date: string;
  name: string;
  activity: string;
  description: string;
  status: TodoStatus;
  entryId: string;
  createdAt: string;
}

export interface SessionUser {
  name: string;
  role: Role;
  jabatan: string;
  mustChangePin: boolean;
  /** Akun uji (lihat `domain/test-account`): hak ubahnya seperti Analyst, hak lihatnya seperti manajer. */
  test?: boolean;
}

export interface LogLine {
  at: string;
  user: string;
  action: string;
  target: string;
  detail: string;
}
