"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition } from "react";

/** Galat tak terduga di halaman mana pun. Detail teknis sengaja tidak ditampilkan. */
export default function ErrorPage({ reset }: { reset: () => void }) {
  const router = useRouter();
  return (
    <main className="page">
      <section className="panel" role="alert">
        <div className="empty">
          <b>Halaman belum bisa ditampilkan</b>
          Terjadi gangguan saat memuat halaman ini. Data yang sudah tersimpan tidak terpengaruh. Coba lagi sebentar;
          jika tetap gagal, hubungi admin.
        </div>
        <div className="row" style={{ padding: "0 18px 20px" }}>
          {/* reset() saja tidak mengambil ulang data server; galat berasal dari sana. */}
          <button className="btn go" onClick={() => startTransition(() => { router.refresh(); reset(); })}>
            Coba lagi
          </button>
          <Link href="/" className="btn">Ke Hari ini</Link>
        </div>
      </section>
    </main>
  );
}
