import "server-only";

import { cookies } from "next/headers";
import { cache } from "react";
import { FreshRequests } from "./stale-policy";

/**
 * Penanda per request: apakah halaman ini dirender dengan data basi (baca Sheets dijawab dari cache
 * sambil disegarkan di latar). Halaman yang basi memasang `AutoRefresh` supaya layar diperbarui sendiri.
 * Di luar render (aksi, route) `cache` tidak membagi objek, jadi penandaan tidak berdampak apa pun.
 */
const flag = cache(() => ({ stale: false }));

export const markStale = (): void => {
  flag().stale = true;
};

export const servedStale = (): boolean => flag().stale;

/**
 * Identitas request yang sedang berjalan: promise `cookies()` sama untuk semua pemanggil dalam satu request
 * (render, aksi, route handler). Di luar request `cookies()` melempar galat dan identitasnya tidak diketahui.
 */
export function requestKey(): object | undefined {
  try {
    return cookies();
  } catch {
    return undefined;
  }
}

const marks = globalThis as typeof globalThis & { __tsFreshRequests?: FreshRequests };
export const freshRequests = (): FreshRequests => (marks.__tsFreshRequests ??= new FreshRequests());

/**
 * Panggil PALING AWAL di setiap route handler non-GET (sebelum `getUser` atau pembacaan master apa pun):
 * request ini tidak boleh memakai data master basi, apa pun bentuk header-nya.
 */
export function requireFreshMaster(): void {
  freshRequests().require(requestKey());
}
