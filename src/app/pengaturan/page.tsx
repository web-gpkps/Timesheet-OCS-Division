import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { ActivitiesPanel, HolidaysPanel, PeoplePanel } from "@/components/SettingsBoard";
import { readLog } from "@/data/log";
import { readMaster } from "@/data/master";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pengaturan" };

type Search = Promise<{ tab?: string }>;
const TABS = [
  { key: "pegawai", label: "Pegawai dan akses" },
  { key: "kegiatan", label: "Kegiatan" },
  { key: "libur", label: "Hari libur" },
  { key: "log", label: "Log aktivitas" },
] as const;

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
          <Link key={t.key} href={`/pengaturan?tab=${t.key}`} aria-current={tab === t.key ? "page" : undefined}>{t.label}</Link>
        ))}
      </nav>

      {tab === "pegawai" && (
        <PeoplePanel
          viewerName={user.name}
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
      {tab === "log" && <LogPanel />}
    </AppShell>
  );
}

async function LogPanel() {
  const lines = await readLog(150);
  return (
    <section className="panel">
      <header><h2>Log aktivitas</h2><span className="note">150 kejadian terakhir; seluruhnya ada di Database (Log Aktivitas)</span></header>
      {lines.length === 0 ? (
        <div className="empty"><b>Belum ada aktivitas tercatat.</b>Setiap mulai, selesai, koreksi, dan penghapusan akan muncul di sini.</div>
      ) : (
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Waktu (WIB)</th><th>Pengguna</th><th>Aksi</th><th>Detail</th></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td style={{ whiteSpace: "nowrap" }}>{l.at}</td>
                  <td>{l.user}</td>
                  <td>{l.action}</td>
                  <td className="clip">{l.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
