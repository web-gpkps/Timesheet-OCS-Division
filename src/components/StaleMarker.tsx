import { servedStale } from "@/sheets/freshness";
import { AutoRefresh } from "./AutoRefresh";

/** Letakkan setelah bagian halaman yang membaca Sheets: dibaca saat dirender, jadi hanya melihat baca yang sudah selesai. */
export function StaleMarker() {
  return servedStale() ? <AutoRefresh /> : null;
}
