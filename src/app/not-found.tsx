import Link from "next/link";

// Segmen akar: `template` di layout tidak berlaku, jadi judulnya ditulis utuh.
export const metadata = { title: { absolute: "Halaman tidak ditemukan · Productivity Dashboard Unit OCS" } };

export default function NotFound() {
  return (
    <main className="page">
      <section className="panel">
        <div className="empty">
          <h1 className="sign" style={{ fontSize: 32 }}>Halaman tidak ditemukan</h1>
          Alamat yang Anda buka tidak ada atau sudah dipindahkan.
        </div>
        <div className="row" style={{ padding: "0 18px 20px" }}>
          <Link href="/" className="btn go">Ke Hari ini</Link>
        </div>
      </section>
    </main>
  );
}
