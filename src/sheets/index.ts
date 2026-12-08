import "server-only";

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after } from "next/server";
import { hashPin } from "@/lib/pin";
import { dateToSerial } from "@/lib/time";
import { googleCredentials, JADWAL_HEADER, RUTIN_HEADER, TAB } from "./config";
import { CachingTransport } from "./caching-transport";
import { fakeInputRows, fakeLatencyMs, fakeRowCount, LatencyTransport } from "./dev-fakes";
import { markStale } from "./freshness";
import { GoogleSheetsTransport } from "./google-transport";
import { MemorySheetsTransport } from "./memory-transport";
import { SupabaseTransport } from "./supabase-transport";
import type { CellValue, SheetsTransport } from "./transport";

export type TransportKind = "google" | "memory" | "supabase";

export function transportKind(): TransportKind {
  const configured = process.env.SHEETS_TRANSPORT?.trim().toLowerCase();
  if (configured === "memory") return "memory";
  if (configured === "google") return "google";
  if (configured === "supabase") return "supabase";
  return process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL ? "google" : "memory";
}

export const isMemoryTransport = (): boolean => transportKind() === "memory";
/** Penyimpanan utama di Supabase (UI membaca Supabase; Sheet menjadi cermin yang disinkronkan). */
export const isSupabaseTransport = (): boolean => transportKind() === "supabase";

/** The PIN every seeded account has in offline mode. Never used against the real sheet. */
export const OFFLINE_DEMO_PIN = "246810";

export const INPUT_HEADER: string[] = [
  "Tanggal", "Nama", "Kegiatan (pilih dari daftar)", "Uraian pekerjaan / output",
  "Jam mulai", "Jam selesai", "Durasi (jam)", "Status", "Link evidence",
  "Catatan / kendala", "Jabatan", "Kode", "Kelompok", "Jenis", "Bulan",
  // Added by this app, right of the manager's columns:
  "ID Entri", "Mulai tercatat (server)", "Selesai tercatat (server)",
  "Terakhir diubah", "Alasan koreksi", "Sumber",
  // Update progress selama pekerjaan berjalan, satu baris per update (lihat domain/progress.ts):
  "Detail Progress",
];
export const TODO_HEADER = [
  "ID", "Tanggal", "Nama", "Kegiatan", "Uraian", "Status", "ID Entri", "Dibuat",
];
export const AKUN_HEADER = [
  "Nama", "Peran", "PIN (hash)", "Wajib ganti PIN", "Gagal berturut-turut",
  "Terkunci hingga (epoch ms)", "Login terakhir", "Aktif",
];
export const LOG_HEADER = ["Waktu (WIB)", "Pengguna", "Aksi", "Objek", "Detail"];

interface MasterFixture {
  pegawai: (string | number)[][];
  kegiatan: (string | number)[][];
  kelompok: string[];
  libur: (string | number)[][];
  abk: Record<string, number>;
}

/** Data contoh mode offline. File JSON-nya hanya ada di lokal (tidak ikut GitHub); dibaca saat dibutuhkan saja. */
function loadFixture(): MasterFixture {
  try {
    return JSON.parse(readFileSync(join(process.cwd(), "src", "fixtures", "master-fixture.json"), "utf-8")) as MasterFixture;
  } catch {
    throw new Error("Mode offline butuh src/fixtures/master-fixture.json (hanya lokal). Buat dengan scripts/export-fixture.py.");
  }
}

/** Agenda 2027 untuk mode offline (opsional; dibuat scripts/export-jadwal.py). Tanggal jadi angka serial seperti di sheet. */
function offlineJadwal(): CellValue[][] {
  try {
    const f = JSON.parse(
      readFileSync(join(process.cwd(), "src", "fixtures", "jadwal-fixture.json"), "utf-8"),
    ) as { rows: string[][] };
    const serial = (d: string): CellValue => (d ? dateToSerial(d) : "");
    return [[...JADWAL_HEADER], ...f.rows.map((r) => [r[0]!, serial(r[1]!), serial(r[2]!), ...r.slice(3)] as CellValue[])];
  } catch {
    return [[...JADWAL_HEADER]];
  }
}

/**
 * Data uji lokal (opsional): bila DUMMY_LOKAL=1, cadangan di docs/data-dummy-lokal/dummy-lokal.json (dibuat scripts/dummy-lokal.ts)
 * dimuat ke memori server offline: baris DUMMY di Input Harian dan SIMULASI di Jadwal / Rutin Selesai. Tidak pernah menyentuh
 * Database asli, dan ditolak di Vercel. Tanpa berkas atau tanpa variabel itu hasilnya kosong.
 */
function dummyLokal(): { input: CellValue[][]; jadwal: CellValue[][]; rutin: CellValue[][] } {
  const kosong = { input: [], jadwal: [], rutin: [] };
  if (process.env.DUMMY_LOKAL !== "1" || process.env.VERCEL) return kosong;
  try {
    const j = JSON.parse(readFileSync(join(process.cwd(), "docs", "data-dummy-lokal", "dummy-lokal.json"), "utf-8")) as {
      input: { sel: CellValue[] }[];
      jadwal: { sel: CellValue[] }[];
      rutinSelesai: { sel: CellValue[] }[];
    };
    return { input: j.input.map((r) => r.sel), jadwal: j.jadwal.map((r) => r.sel), rutin: j.rutinSelesai.map((r) => r.sel) };
  } catch {
    return kosong;
  }
}

function offlineSheet(): Record<string, CellValue[][]> {
  const m = loadFixture();
  const uji = dummyLokal();
  const blank = (n: number): CellValue[][] => Array.from({ length: n }, () => []);
  const pegawai: CellValue[][] = [
    ["DAFTAR PEGAWAI OCS"], [""], [""],
    ["No", "Nama", "Jabatan", "Jam efektif per hari"],
    ...m.pegawai.map((p, i) => [i + 1, p[0]!, p[1]!, p[2]!] as CellValue[]),
  ];
  const kegiatan: CellValue[][] = [
    ["DAFTAR PILIHAN KEGIATAN"], [""], [""],
    ["Pilihan kegiatan", "Kode", "Kelompok", "Uraian kegiatan", "Frekuensi", "", "Daftar kelompok"],
    ...m.kegiatan.map((k, i) => [...(k as CellValue[]), "", m.kelompok[i] ?? ""]),
  ];
  const libur: CellValue[][] = [
    ["LIBUR NASIONAL & CUTI BERSAMA"], [""], [""],
    ["Tanggal", "Keterangan", "Jenis", "Hari"],
    ...m.libur.map((l) => [l[0]!, l[1]!, l[2]!] as CellValue[]),
  ];
  const laporan: CellValue[][] = [...blank(28)];
  Object.entries(m.abk).forEach(([group, hours], i) => {
    laporan[28 + i] = ["", group, "", "", "", hours as CellValue];
  });
  const roles = ["Division Head", "Admin Analyst", "Analyst"];
  const akun: CellValue[][] = [
    AKUN_HEADER,
    ...m.pegawai
      .filter((p) => p[0])
      .map((p, i) => [p[0]!, roles[i] ?? "Analyst", hashPin(OFFLINE_DEMO_PIN), "TIDAK", 0, 0, "", "YA"] as CellValue[]),
  ];
  return {
    [TAB.input]: [[], [], [], INPUT_HEADER, ...fakeInputRows(fakeRowCount(), m.pegawai.map((p) => String(p[0])).filter(Boolean)), ...uji.input],
    [TAB.pegawai]: pegawai,
    [TAB.kegiatan]: kegiatan,
    [TAB.libur]: libur,
    [TAB.laporan]: laporan,
    [TAB.todo]: [TODO_HEADER],
    [TAB.jadwal]: [...offlineJadwal(), ...uji.jadwal],
    [TAB.rutinSelesai]: [[...RUTIN_HEADER], ...uji.rutin],
    [TAB.akun]: akun,
    [TAB.log]: [LOG_HEADER],
  };
}

/**
 * Pekerjaan latar sesudah respons (penyegaran data basi). `after` menjaga fungsi tetap hidup di Vercel;
 * di luar request (skrip, uji) promise-nya berjalan sendiri.
 */
export function runInBackground(task: Promise<unknown>): void {
  try {
    after(task);
  } catch {
    // Di luar lingkup request: tidak ada yang perlu dititipi.
  }
}

// Held on globalThis so the offline fake survives dev-server hot reloads.
const store = globalThis as typeof globalThis & { __tsTransport?: SheetsTransport };

const caching = (inner: SheetsTransport): SheetsTransport =>
  new CachingTransport(inner, { background: runInBackground, onStale: markStale });

function build(): SheetsTransport {
  if (transportKind() === "supabase") {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim() || "";
    // Tanpa pembungkus cache Google: SupabaseTransport sudah hemat (tanya revisi dulu, unduh hanya bila berubah).
    return new SupabaseTransport({ url, serverKey: process.env.SUPABASE_SECRET_KEY?.trim() ?? "" });
  }
  if (transportKind() === "memory") {
    if (process.env.VERCEL) {
      throw new Error(
        "SHEETS_TRANSPORT=memory tidak boleh dipakai di Vercel: semua akun offline memakai PIN demo.",
      );
    }
    const memory = new MemorySheetsTransport(offlineSheet());
    const latency = fakeLatencyMs();
    if (latency === 0) return memory;
    // Alat ukur lokal (lihat dev-fakes.ts): jeda ala Google di balik CachingTransport yang sama dengan produksi.
    return caching(new LatencyTransport(memory, latency, latency + 150));
  }
  return caching(new GoogleSheetsTransport(googleCredentials()));
}

export function getTransport(): SheetsTransport {
  store.__tsTransport ??= build();
  return store.__tsTransport;
}

/** Transport Supabase untuk panggilan khusus (daftar akun); null bila penyimpanan bukan Supabase. */
export function getSupabaseTransport(): SupabaseTransport | null {
  if (!isSupabaseTransport()) return null;
  // Tanpa instanceof: setelah hot reload di dev, instance lama berasal dari modul lama.
  return getTransport() as SupabaseTransport;
}
