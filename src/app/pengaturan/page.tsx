import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { ActivitiesPanel, HolidaysPanel, PeoplePanel, TestAccountPanel } from "@/components/SettingsBoard";
import { readEntriesAll } from "@/data/entries";
import { isTestName } from "@/domain/test-account";
import { readLog } from "@/data/log";
import { readMaster } from "@/data/master";
import { StaleMarker } from "@/components/StaleMarker";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

type Search = Promise<{ tab?: string }>;
const TABS = [
  { key: "pegawai", label: "Pegawai dan akses" },
  { key: "kegiatan", label: "Kegiatan" },
  { key: "libur", label: "Hari libur" },
  { key: "uji", label: "Akun uji" },
  { key: "log", label: "Log aktivitas" },
] as const;

// Judul dokumen membedakan tab, supaya pembaca layar dan riwayat peramban tahu tab mana yang terbuka.
export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  const { tab } = await searchParams;
  return { title: `${(TABS.find((t) => t.key === tab) ?? TABS[0]).label} · Pengaturan` };
}

export default async function SettingsPage({ searchParams }: { searchParams: Search }) {
  const user = await requireAdmin();
  const { tab: tabParam } = await searchParams;
  const tab = TABS.find((t) => t.key === tabParam)?.key ?? "pegawai";
  const master = await readMaster();

  return (
    <AppShell user={user} active="settings">
      <div className="page-head">
        <div>
          <h1>Pengaturan</h1>
          <p>Data induk yang dibaca dan ditulis ke Database (Pegawai, Kegiatan, dan Libur).</p>
        </div>
      </div>
      <nav className="tabs" aria-label="Bagian pengaturan">
        {TABS.map((t) => (
          // Tab log membaca Log Aktivitas sendiri; prefetch penuhnya menambah baca Sheets, jadi hanya tab master yang di-prefetch.
          <Link key={t.key} href={`/pengaturan?tab=${t.key}`} prefetch={t.key === "log" ? undefined : true} aria-current={tab === t.key ? "page" : undefined}>{t.label}</Link>
        ))}
      </nav>

      {tab === "pegawai" && (
        <PeoplePanel
          people={master.people.map((p) => ({
            name: p.name, jabatan: p.jabatan, hoursPerDay: p.hoursPerDay, role: p.role,
            active: p.active, hasPin: p.hasPin, mustChangePin: p.mustChangePin,
          }))}
        />
      )}
      {tab === "kegiatan" && (
        <ActivitiesPanel
          groups={master.groups}
          activities={master.activities.map((a) => ({
            name: a.name, code: a.code, group: a.group, description: a.description, frequency: a.frequency,
          }))}
        />
      )}
      {tab === "libur" && (
        <HolidaysPanel holidays={master.holidays.map((h) => ({ date: h.date, name: h.name, kind: h.kind }))} />
      )}
      {tab === "uji" && <TestAccountSection account={master.testAccount} />}
      {tab === "log" && <LogPanel />}
    </AppShell>
  );
}

async function TestAccountSection({ account }: { account: Awaited<ReturnType<typeof readMaster>>["testAccount"] }) {
  const entries = account ? (await readEntriesAll()).filter((e) => isTestName(e.name)).length : 0;
  return (
    <TestAccountPanel
      status={account ? { active: account.active, hasPin: account.hasPin } : null}
      entryCount={entries}
    />
  );
}

async function LogPanel() {
  const lines = await readLog(150);
  return (
    <section className="panel">
      <header><h2>Log aktivitas</h2><span className="note">150 kejadian terakhir; seluruhnya ada di Database (Log Aktivitas)</span></header>
      {/* Dirender setelah baca log selesai; AppShell sudah lewat sebelum log dibaca. */}
      <StaleMarker />
      {lines.length === 0 ? (
        <div className="empty"><b>Belum ada aktivitas tercatat.</b>Setiap mulai, selesai, koreksi, dan penghapusan akan muncul di sini.</div>
      ) : (
        <div className="scroll" role="region" aria-label="Tabel log aktivitas">
          <table className="t cards">
            <caption className="sr-only">Log aktivitas, 150 kejadian terakhir</caption>
            <thead><tr><th>Waktu (WIB)</th><th>Pengguna</th><th>Aksi</th><th>Sasaran</th><th>Detail</th></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td data-label="Waktu (WIB)" className="tnum" style={{ whiteSpace: "nowrap" }}>{l.at}</td>
                  <td data-label="Pengguna">{l.user}</td>
                  <td data-label="Aksi">{l.action}</td>
                  <td data-label="Sasaran" className="clip">{l.target}</td>
                  <td data-label="Detail" className="clip">{l.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
