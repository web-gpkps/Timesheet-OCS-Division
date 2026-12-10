import "server-only";

import { headers } from "next/headers";
import { roleFromLabel } from "@/domain/access";
import { isTestName } from "@/domain/test-account";
import type { Activity, Holiday, Person, Role } from "@/domain/types";
import { ROLE_LABEL } from "@/domain/types";
import { serialToDate } from "@/lib/time";
import { getSupabaseTransport, getTransport, runInBackground } from "@/sheets";
import { TAB } from "@/sheets/config";
import { freshRequests, markStale, requestKey } from "@/sheets/freshness";
import { MASTER_STALE_MS, MASTER_TTL_MS, mayServeStale } from "@/sheets/stale-policy";
import { SwrCell } from "@/sheets/swr-cell";
import type { CellValue } from "@/sheets/transport";

export interface MasterData {
  people: Person[];
  activities: Activity[];
  holidays: Holiday[];
  /** Akun uji (lihat `domain/test-account`): sengaja TIDAK ada di `people`. Null bila belum dibuat. */
  testAccount: Person | null;
  /** ABK standard hours per month, keyed by activity group (sheet `Laporan Direksi` F29:F37). */
  abk: Record<string, number>;
  groups: string[];
}

export const PEGAWAI_FIRST_ROW = 5;
export const PEGAWAI_LAST_ROW = 12;
export const KEGIATAN_FIRST_ROW = 5;
export const KEGIATAN_LAST_ROW = 73;
export const LIBUR_FIRST_ROW = 5;
export const LIBUR_LAST_ROW = 44;

const text = (v: CellValue | undefined): string => (v === undefined ? "" : String(v).trim());
const num = (v: CellValue | undefined, fallback = 0): number => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : fallback;
};

/**
 * Master data changes rarely and is read on every page (and on every request, to resolve the signed-in
 * user), so it is held to protect the Sheets read quota (~60/minute). Segar selama 20 detik. Sesudah itu
 * satu render halaman GET dilayani dari data lama (paling lama 10 menit) sementara satu penyegaran berjalan di
 * latar; permintaan lain menunggu penyegaran itu. Server action dan route non-GET tidak pernah menerima data
 * lama (lihat `staleAllowed`). Writes made through the app drop it at once.
 */
const TTL_MS = MASTER_TTL_MS;
const STALE_MS = MASTER_STALE_MS;
const store = globalThis as typeof globalThis & { __tsMasterCell?: SwrCell<MasterData> };

/** Waktu baca tertua di antara range yang membentuk sebuah `MasterData` (cadangan Google lebih tua dari saat pemuatan). */
const bornAt = new WeakMap<MasterData, number>();

/**
 * Hanya render halaman GET yang boleh basi: tidak ada penanda eksplisit dari route handler non-GET
 * (`requireFreshMaster`) dan header lolos daftar putih. Di luar request atau bila ragu: segar.
 */
async function requestMayBeStale(): Promise<boolean> {
  try {
    return mayServeStale(await headers(), freshRequests(), requestKey());
  } catch {
    return false;
  }
}

function cell(): SwrCell<MasterData> {
  return (store.__tsMasterCell ??= new SwrCell<MasterData>({
    ttlMs: TTL_MS,
    staleMs: STALE_MS,
    load: (mode) => load(mode === "cold" ? TTL_MS : 0),
    scope: requestScope,
    allowStale: requestMayBeStale,
    bornAt: (data) => bornAt.get(data),
    background: runInBackground,
    onStale: markStale,
  }));
}

export function invalidateMaster(): void {
  store.__tsMasterCell?.invalidate();
}

export function readMaster(): Promise<MasterData> {
  return cell().read();
}

/**
 * Satu request memakai satu jawaban: `userByName` (di `getUser`) dan halaman/aksi sama-sama memanggil `readMaster`.
 * Tanpa identitas request, pemanggil kedua melihat penyegaran yang baru dimulai pemanggil pertama dan
 * menunggunya, sehingga halaman atau aksi tetap menunggu Google. `cookies()` mengembalikan promise yang sama
 * sepanjang satu request; di luar request ia melempar galat dan identitasnya tidak diketahui (jalan aman: menunggu).
 */
function requestScope(): object | undefined {
  return requestKey();
}

/** Baris akun dalam bentuk tab `Akun` lama (nama, peran, tanda sandi, wajib ganti, …, aktif); dari Supabase bila itu penyimpanannya. */
async function accountRows(keep: { cacheMs: number; onServed: (readAt: number) => void }): Promise<CellValue[][]> {
  const db = getSupabaseTransport();
  if (!db) return getTransport().readRange(`'${TAB.akun}'!A2:H`, keep);
  const list = await db.call<{ nama: string; peran: string; aktif: boolean; wajib_ganti: boolean }[]>("ts_accounts", {});
  keep.onServed(Date.now());
  return list.map((a) => [a.nama, a.peran, "supabase", a.wajib_ganti ? "YA" : "TIDAK", 0, 0, "", a.aktif ? "YA" : "TIDAK"]);
}

/**
 * `cacheMs` untuk transport: pemuatan awal (juga sesudah tulisan sendiri, yang sudah menambal cache transport)
 * boleh memakai cache transport; penyegaran selalu membaca Google, tetapi memakai cadangan bila Google menolak.
 */
async function load(cacheMs: number): Promise<MasterData> {
  const t = getTransport();
  let oldest = Infinity;
  const keep = { cacheMs, onServed: (readAt: number) => { oldest = Math.min(oldest, readAt); } };
  const [pegawai, akun, kegiatan, libur, laporan] = await Promise.all([
    t.readRange(`'${TAB.pegawai}'!A${PEGAWAI_FIRST_ROW}:D${PEGAWAI_LAST_ROW}`, keep),
    accountRows(keep),
    t.readRange(`'${TAB.kegiatan}'!A${KEGIATAN_FIRST_ROW}:G${KEGIATAN_LAST_ROW}`, keep),
    t.readRange(`'${TAB.libur}'!A${LIBUR_FIRST_ROW}:C${LIBUR_LAST_ROW}`, keep),
    t.readRange(`'${TAB.laporan}'!B29:F37`, keep),
  ]);

  const accounts = new Map(akun.map((row) => [text(row[0]).toLowerCase(), row]));
  const people: Person[] = [];
  pegawai.forEach((row, index) => {
    const name = text(row[1]);
    if (!name || isTestName(name)) return; // akun uji tidak boleh menjadi pegawai
    const account = accounts.get(name.toLowerCase());
    people.push({
      name,
      jabatan: text(row[2]),
      hoursPerDay: num(row[3], 6),
      role: account ? roleFromLabel(text(account[1])) : null,
      active: account ? text(account[7]).toUpperCase() !== "TIDAK" : false,
      hasPin: account ? text(account[2]) !== "" : false,
      mustChangePin: account ? text(account[3]).toUpperCase() === "YA" : false,
      row: PEGAWAI_FIRST_ROW + index,
    });
  });

  const testRow = akun.find((row) => isTestName(text(row[0])));
  const testAccount: Person | null = testRow
    ? {
        name: text(testRow[0]),
        jabatan: "Admin Testing",
        hoursPerDay: 6,
        role: "analyst", // hak ubah selalu seperti Analyst; hak lihat tim datang dari penanda `test` pada sesi
        active: text(testRow[7]).toUpperCase() !== "TIDAK",
        hasPin: text(testRow[2]) !== "",
        mustChangePin: text(testRow[3]).toUpperCase() === "YA",
        row: 0,
      }
    : null;

  const activities: Activity[] = [];
  const groups: string[] = [];
  kegiatan.forEach((row, index) => {
    if (text(row[6])) groups.push(text(row[6]));
    const name = text(row[0]);
    if (!name) return;
    activities.push({
      name,
      code: text(row[1]),
      group: text(row[2]),
      description: text(row[3]),
      frequency: text(row[4]),
      row: KEGIATAN_FIRST_ROW + index,
    });
  });

  const holidays: Holiday[] = [];
  libur.forEach((row, index) => {
    const raw = row[0];
    if (raw === undefined || raw === "") return;
    const date = typeof raw === "number" ? serialToDate(raw) : text(raw).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    holidays.push({
      date,
      name: text(row[1]),
      kind: text(row[2]),
      row: LIBUR_FIRST_ROW + index,
    });
  });

  const abk: Record<string, number> = {};
  for (const row of laporan) {
    const group = text(row[0]);
    if (group && typeof row[4] === "number") abk[group] = row[4];
  }

  const data = { people, activities, holidays, testAccount, abk, groups };
  if (Number.isFinite(oldest)) bornAt.set(data, oldest);
  return data;
}

export const roleLabelOf = (role: Role | null): string => (role ? ROLE_LABEL[role] : "—");
