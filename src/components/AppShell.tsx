import Link from "next/link";
import { logoutAction } from "@/app/actions";
import { isAdmin, isManagerUser } from "@/domain/access";
import { ROLE_LABEL, type SessionUser } from "@/domain/types";
import { PresentToggle } from "./PresentToggle";
import { StaleMarker } from "./StaleMarker";

/** Dua huruf awal untuk lencana nama: "Melisa Zahara" → "MZ". */
const initials = (name: string): string =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

type Tab = "today" | "history" | "report" | "settings";

/** Ikon garis 24px untuk bilah menu bawah (ponsel). */
const ICON: Record<Tab, React.ReactNode> = {
  today: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  history: <><path d="M4 6h16M4 12h16M4 18h10" /></>,
  report: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  settings: <><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></>,
};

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
  const manager = isManagerUser(user);
  const tabs: { key: Tab; href: string; label: string; short: string; show: boolean }[] = [
    { key: "today", href: "/", label: "Hari ini", short: "Hari ini", show: true },
    { key: "history", href: "/riwayat", label: "Riwayat", short: "Riwayat", show: true },
    { key: "report", href: "/rekap", label: "Rekap dan laporan", short: "Rekap", show: manager },
    { key: "settings", href: "/pengaturan", label: "Pengaturan", short: "Pengaturan", show: isAdmin(user.role) },
  ];
  const visible = tabs.filter((t) => t.show);
  return (
    <>
      <header className="topbar">
        <Link href="/" className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/gapura-logo-putih.png" alt="Gapura Angkasa" />
          <b>Productivity Dashboard Unit OCS</b>
        </Link>
        <nav className="nav" aria-label="Menu utama">
          {visible.map((t) => (
            <Link key={t.key} href={t.href} prefetch aria-current={active === t.key ? "page" : undefined}>
              {t.label}
            </Link>
          ))}
        </nav>
        <div className="who">
          <PresentToggle />
          <form action={logoutAction}>
            <button className="btn small ghost">
              Keluar
            </button>
          </form>
          <span className="who-sep" aria-hidden />
          <span className="who-me">
            <span className="avatar" aria-hidden>{initials(user.name)}</span>
            <span className="who-text">
              <b>{user.name}</b>
              <small>{user.test ? "Admin Testing" : ROLE_LABEL[user.role]}</small>
            </span>
          </span>
        </div>
      </header>
      <main className="page">
        {children}
        <StaleMarker />
      </main>
      {/* Ponsel: menu pindah ke bawah layar (terjangkau jempol); menu atas disembunyikan lewat CSS. */}
      <nav className="tabbar no-print" aria-label="Menu bawah">
        {visible.map((t) => (
          <Link key={t.key} href={t.href} aria-current={active === t.key ? "page" : undefined}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICON[t.key]}</svg>
            <span>{t.short}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}
