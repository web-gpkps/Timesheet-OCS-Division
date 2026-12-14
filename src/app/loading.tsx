/**
 * Kerangka sementara selama halaman memuat; berlaku untuk /, /riwayat, /rekap, /pengaturan.
 * AppShell dirender per halaman, jadi bilah atas ikut diganti kerangka dengan tinggi yang sama
 * (menu dan akun berupa blok kosong) agar tidak melompat saat isinya tiba.
 */
export default function Loading() {
  return (
    <>
      <header className="topbar">
        <span className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/gapura-logo-putih.png" alt="" />
          <b>Productivity Dashboard Unit OCS</b>
        </span>
        <div className="nav skel-nav" aria-hidden>
          <span className="skel pill" />
          <span className="skel pill" />
          <span className="skel pill" />
        </div>
        <div className="who" aria-hidden>
          <span className="skel pill" />
        </div>
      </header>
      <main className="page" aria-busy="true">
        <p role="status" className="sr-only">Memuat halaman…</p>
        <div className="stack" aria-hidden>
          <div className="skel title" />
          <div className="skel block" />
          <div className="skel block" />
        </div>
      </main>
    </>
  );
}
