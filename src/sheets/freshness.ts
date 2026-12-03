import "server-only";

import { cache } from "react";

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
