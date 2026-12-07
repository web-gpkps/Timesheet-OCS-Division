import Link from "next/link";
import { logoutAction } from "@/app/actions";
import { isAdmin, isManager } from "@/domain/access";
import { ROLE_LABEL, type SessionUser } from "@/domain/types";
import { PresentToggle } from "./PresentToggle";
import { StaleMarker } from "./StaleMarker";

type Tab = "today" | "history" | "report" | "settings";

/** Frame for every signed-in page. Rekap and Pengaturan are shown only to managers. */
export function AppShell({
  user,
  active,
  children,
}: {
  user: SessionUser;
  /** Kosong untuk halaman yang bukan salah satu menu (mis. ganti kata sandi). */
  active?: Tab;
  children: React.ReactNode;
}) {
  const manager = isManager(user.role);
  const tabs: { key: Tab; href: string; label: string; show: boolean }[] = [
    { key: "today", href: "/", label: "Hari ini", show: true },
    { key: "history", href: "/riwayat", label: "Riwayat", show: true },
    { key: "report", href: "/rekap", label: "Rekap dan laporan", show: manager },
    { key: "settings", href: "/pengaturan", label: "Pengaturan", show: isAdmin(user.role) },
  ];
  return (
    <>
      <header className="topbar">
        <Link href="/" className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/gapura-logo-putih.png" alt="Gapura Angkasa" />
          <b>Timesheet OCS</b>
        </Link>
        <nav className="nav" aria-label="Menu utama">
          {tabs.filter((t) => t.show).map((t) => (
            <Link key={t.key} href={t.href} prefetch aria-current={active === t.key ? "page" : undefined}>
              {t.label}
            </Link>
          ))}
        </nav>
        <div className="who">
          <PresentToggle />
          <span>
            {user.name}
            <small>{ROLE_LABEL[user.role]}</small>
          </span>
          <Link href="/ganti-pin" className="btn small ghost">
            Ganti kata sandi
          </Link>
          <form action={logoutAction}>
            <button className="btn small ghost">
              Keluar
            </button>
          </form>
        </div>
      </header>
      <main className="page">
        {children}
        <StaleMarker />
      </main>
    </>
  );
}
