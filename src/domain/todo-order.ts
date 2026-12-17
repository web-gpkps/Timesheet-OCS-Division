interface Orderable {
  status: "Belum" | "Berjalan" | "Selesai" | "Batal";
  tertunda?: boolean;
}

/**
 * Urutan kartu Rencana Kerja Diluar Agenda: yang sedang berjalan paling atas, lalu yang Tertunda, lalu rencana yang
 * menunggu tombol Mulai (yang terbaru di atas), dan yang Selesai paling bawah. Sama untuk semua akun.
 */
export function orderTodos<T extends Orderable>(visible: readonly T[]): T[] {
  const waiting = visible.filter((t) => t.status === "Belum").reverse();
  return [
    ...visible.filter((t) => t.status === "Berjalan"),
    ...waiting.filter((t) => t.tertunda),
    ...waiting.filter((t) => !t.tertunda),
    ...visible.filter((t) => t.status === "Selesai"),
  ];
}
