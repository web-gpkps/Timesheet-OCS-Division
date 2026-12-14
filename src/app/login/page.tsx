import { redirect } from "next/navigation";
import { LoginForm } from "@/components/AuthForms";
import { readMaster } from "@/data/master";
import { getUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Masuk" };

export default async function LoginPage() {
  if (await getUser()) redirect("/");
  let names: string[] = [];
  let unavailable = false;
  try {
    // Only people who can actually sign in are offered.
    const master = await readMaster();
    names = master.people.filter((p) => p.active && p.role && p.hasPin).map((p) => p.name);
    // Akun uji bukan pegawai (tidak ada di people), tetapi tetap perlu ada di daftar agar bisa masuk.
    if (master.testAccount?.active && master.testAccount.hasPin) names.push(master.testAccount.name);
  } catch (error) {
    console.error("Daftar nama login gagal dimuat", error);
    unavailable = true;
  }

  return (
    <div className="gate">
      <section className="gate-art">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="logo" src="/gapura-logo-putih.png" alt="Gapura Angkasa" />
        <div>
          <h1>Productivity Dashboard Unit OCS</h1>
          <p className="org">Customer Service Division - PT Gapura Angkasa</p>
          <p>
            Aplikasi pencatatan pekerjaan harian Customer Service Division. Waktu mulai dan selesai tercatat
            otomatis, tersimpan dan terekap otomatis, serta menjadi dasar laporan beban kerja.
          </p>
        </div>
        <span className="rwy" aria-hidden />
      </section>
      <main className="gate-form">
        {unavailable ? (
          <div className="banner bad" role="alert">
            Data belum bisa dimuat dari Database. Muat ulang halaman sebentar lagi; jika tetap gagal,
            hubungi admin.
          </div>
        ) : names.length === 0 ? (
          <div className="banner warn">
            Belum ada akun yang bisa masuk. Jalankan <code>npm run setup-sheet</code> untuk membuat akun awal.
          </div>
        ) : (
          <div className="gate-box">
            <LoginForm names={names} />
            <p className="note gate-hint">Kata sandi minimal 6 karakter. Tombol Masuk aktif setelah kata sandi terisi.</p>
          </div>
        )}
      </main>
    </div>
  );
}
