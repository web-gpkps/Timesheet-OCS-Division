import { AppShell } from "@/components/AppShell";
import { HistoryBoard } from "@/components/HistoryBoard";
import { HistoryFilters } from "@/components/HistoryFilters";
import type { Periode } from "@/components/PeriodFields";
import { readEntries, readEntriesAll } from "@/data/entries";
import { readMaster } from "@/data/master";
import { canSeeTestData, canSkipReason, isAdmin, isManagerUser } from "@/domain/access";
import { ENTRY_STATUSES } from "@/domain/types";
import { toMergedRow } from "@/domain/to-row";
import { headers } from "next/headers";
import { requireUser } from "@/lib/auth";
import { formatDateShort, formatHours, isIsoDate } from "@/lib/time";
import { filterHistory } from "./data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Riwayat" };

type Search = Promise<{ bulan?: string; nama?: string; status?: string; periode?: string; tanggal?: string; tahun?: string }>;
const PERIODES: readonly Periode[] = ["harian", "mingguan", "bulanan", "tahunan"];

export default async function HistoryPage({ searchParams }: { searchParams: Search }) {
  // Auth dan pembacaan data berjalan bersamaan; redirect requireUser tetap berlaku sebelum apa pun dirender.
  const [user, rawQuery, master, entriesAll, head] = await Promise.all([requireUser(), searchParams, readMaster(), readEntriesAll(), headers()]);
  const entries = canSeeTestData(user) ? entriesAll : await readEntries();
  // Bawaan tanpa pilihan: Semua di layar lebar, Harian (hari ini) di HP (iOS dan Android).
  const onPhone = /Android|iPhone|iPod|Mobile/i.test(head.get("user-agent") ?? "");
  const chosen = Boolean(rawQuery.periode || rawQuery.bulan);
  const query = chosen ? rawQuery : { ...rawQuery, periode: onPhone ? "harian" : "semua" };
  const { month, person, status, people, rows, before, today } = filterHistory(user, query, master, entries);
  // Satu pekerjaan, satu baris: sesi yang sudah dilanjutkan tidak tampil sendiri dan tidak dihitung lagi sebagai Tertunda/Selesai.
  // Jam kerja tetap dijumlah dari semua sesi (rows), tanpa jeda antarsesi.
  const shown = rows.filter((e) => !e.superseded);
  // Isian awal menu periode: sama dengan yang dipakai saring, atau bulan ini bila belum memilih.
  const period = {
    periode: (PERIODES as readonly string[]).includes(query.periode ?? "") ? (query.periode as Periode) : ("bulanan" as Periode),
    tanggal: isIsoDate(query.tanggal ?? "") ? query.tanggal! : today,
    bulan: month,
    tahun: /^d{4}$/.test(query.tahun ?? "") ? query.tahun! : today.slice(0, 4),
  };

  const hours = rows
    .filter((e) => e.hours !== null && e.kind !== "Tidak bekerja")
    .reduce((s, e) => s + e.hours!, 0);

  return (
    <AppShell user={user} active="history">
      <div className="page-head">
        <div>
          <h1>Riwayat</h1>
          <p>
            {isManagerUser(user)
              ? isAdmin(user.role)
                ? "Seluruh pekerjaan tim."
                : "Seluruh pekerjaan tim. Anda bisa mengubah pekerjaan Anda sendiri."
              : "Pekerjaan Anda dan sesama Analyst. Anda hanya bisa mengubah milik sendiri."}
          </p>
        </div>
      </div>

      <HistoryFilters
        today={today}
        month={month}
        initial={period}
        allInitial={query.periode === "semua"}
        people={people.map((p) => p.name)}
        person={person}
        statuses={ENTRY_STATUSES}
        status={status}
      />

      <div className="kpis" style={{ marginBottom: 20 }}>
        <div className="kpi"><div className="n">{formatHours(hours)}</div><div className="l">jam kerja tercatat</div></div>
        <div className="kpi"><div className="n">{shown.length}</div><div className="l">pekerjaan</div></div>
        <div className="kpi"><div className="n">{shown.filter((e) => e.status === "Selesai").length}</div><div className="l">selesai</div></div>
        <div className={`kpi${shown.some((e) => e.status === "Tertunda") ? " warn" : ""}`}>
          <div className="n">{shown.filter((e) => e.status === "Tertunda").length}</div>
          <div className="l">tertunda</div>
        </div>
      </div>

      <HistoryBoard
        entries={shown.map((e) => toMergedRow(e, before.get(e.id), formatHours, formatDateShort))}
        activities={master.activities.map((a) => ({ name: a.name, group: a.group, code: a.code }))}
        today={today}
        viewerName={user.name}
        canEditAll={isAdmin(user.role)}
        reasonOptional={canSkipReason(user)}
        editableNames={master.people.filter((p) => p.active && p.role).map((p) => p.name)}
        excelFilter={new URLSearchParams({ ...(person && { nama: person }), ...(status && { status }) }).toString()}
        month={month}
        period={period}
        allInitial={query.periode === "semua"}
      />
    </AppShell>
  );
}
