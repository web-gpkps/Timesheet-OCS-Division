"use client";

import { networkDays } from "@/domain/report";
import { daysInMonth, formatDateShort, formatHours, weekRange } from "@/lib/time";
import { PeriodFields, usePeriod } from "./PeriodFields";

/** Rekap satu hari milik pengguna: jam selesai tercatat, jumlah pekerjaan, yang selesai, dan yang tertunda. */
export interface DaySummary {
  date: string;
  hours: number;
  jobs: number;
  done: number;
  tertunda: number;
  /** Jam hari tidak masuk (sakit/cuti/izin) pada hari itu; mengurangi acuan jam. */
  leave: number;
}

/** Awal dan akhir rentang menurut pilihan periode; null bila isiannya belum lengkap. */
function rangeOf(p: ReturnType<typeof usePeriod>): { from: string; to: string } | null {
  if (!p.valid) return null;
  if (p.periode === "harian") return { from: p.tanggal, to: p.tanggal };
  if (p.periode === "mingguan") return weekRange(p.tanggal);
  if (p.periode === "bulanan") return { from: `${p.bulan}-01`, to: `${p.bulan}-${String(daysInMonth(p.bulan)).padStart(2, "0")}` };
  return { from: `${p.tahun}-01-01`, to: `${p.tahun}-12-31` };
}

/**
 * Isi panel "Ringkasan Anda": jam tercatat selesai untuk hari ini, lalu bisa dialihkan ke harian, mingguan, bulanan,
 * tahunan atau tanggal lain dengan pilihan yang sama seperti menu Download Report.
 */
export function RingkasanPeriode({
  days,
  holidays,
  hoursPerDay,
  today,
  late,
  running,
}: {
  days: readonly DaySummary[];
  holidays: readonly string[];
  hoursPerDay: number;
  today: string;
  /** Sudah lewat pukul 17.00 (hanya dipakai untuk pengingat hari ini). */
  late: boolean;
  running: boolean;
}) {
  const p = usePeriod(today, today.slice(0, 7), Number(today.slice(0, 4)), "harian");
  const range = rangeOf(p);
  const isToday = p.periode === "harian" && p.tanggal === today;

  const inRange = range ? days.filter((d) => d.date >= range.from && d.date <= range.to) : [];
  const hours = inRange.reduce((s, d) => s + d.hours, 0);
  const jobs = inRange.reduce((s, d) => s + d.jobs, 0);
  const done = inRange.reduce((s, d) => s + d.done, 0);
  const tertunda = inRange.reduce((s, d) => s + d.tertunda, 0);

  // Acuan jam: hari kerja (tanpa Sabtu, Minggu, dan hari libur) dalam rentang, dihitung sampai hari ini bila rentangnya belum habis.
  // Hitungan hanya memakai pekerjaan yang sudah selesai, dimulai dari yang pertama milik sendiri: sebelum itu belum memakai aplikasi, jadi bukan hari yang "kosong".
  const holidaySet = new Set(holidays);
  const firstDate = days.filter((d) => d.done > 0).reduce<string | null>((m, d) => (m === null || d.date < m ? d.date : m), null);
  const countFrom = range && firstDate && firstDate > range.from ? firstDate : range?.from ?? "";
  const sinceFirst = Boolean(range && countFrom > range.from && p.periode !== "harian");
  const counted = range && countFrom <= today ? networkDays(countFrom, range.to < today ? range.to : today, holidaySet) : 0;
  // Hari tidak masuk (sakit/cuti/izin) tidak dihitung: jamnya mengurangi acuan, sama dengan aturan Rekap (hari kerja x jam - cuti).
  const leaveInCounted = range && countFrom <= today ? days.filter((d) => d.date >= countFrom && d.date <= (range.to < today ? range.to : today)).reduce((s, d) => s + d.leave, 0) : 0;
  const base = p.periode === "harian" ? hoursPerDay : counted * hoursPerDay;
  const target = Math.max(0, base - leaveInCounted);
  const leaveDays = range ? inRange.filter((d) => d.leave > 0).length : 0;
  const leaveToday = isToday && inRange.some((d) => d.leave > 0);
  const pct = target > 0 ? Math.min(100, Math.round((hours / target) * 100)) : leaveDays > 0 ? 100 : 0;
  const daysWithWork = new Set(inRange.filter((d) => d.done > 0).map((d) => d.date)).size;

  const what = isToday ? "hari ini" : p.periode === "harian" && range ? `pada ${formatDateShort(range.from)}` : p.cakupan ? `dalam ${p.cakupan}` : "";

  return (
    <div className="body ring-body">
      <div className="ring-period">
        <PeriodFields p={p} />
      </div>
      {!range ? <p className="note">Isi tanggalnya dulu.</p> : (
        <>
          <div className="row" style={{ alignItems: "baseline", gap: 10 }}>
            <span className="big-n">{formatHours(hours)}</span>
            <span className="note">tercatat selesai {what}</span>
          </div>
          <div className="gauge" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Jam tercatat dibanding acuan">
            <i style={{ width: `${pct}%` }} />
          </div>
          <p className="note">
            {jobs} pekerjaan, {done} selesai{tertunda > 0 ? `, ${tertunda} tertunda` : ""}.
            {leaveDays > 0 && <>{" "}{p.periode === "harian" ? (isToday ? "Hari ini ditandai tidak masuk" : "Hari itu ditandai tidak masuk") : `${leaveDays} hari ditandai tidak masuk`}: tidak dihitung sebagai hari kosong.</>}
            {p.periode !== "harian" && (
              <>
                {" "}Ada pekerjaan selesai di {daysWithWork} dari {counted} hari kerja
                {sinceFirst ? ` sejak pekerjaan selesai pertama (${formatDateShort(countFrom)})` : ""}
                {range.to > today && range.from <= today ? " sampai hari ini" : ""}; acuan {formatHours(target)} ({hoursPerDay} jam per hari kerja).
              </>
            )}
          </p>
          {isToday && late && jobs === 0 && !leaveToday && (
            <p className="banner warn" style={{ marginTop: 14 }}>
              Sudah lewat pukul 17.00 dan belum ada pekerjaan tercatat. Isi lewat “Isi pekerjaan terlewat”
              pada daftar di bawah.
            </p>
          )}
          {isToday && late && jobs > 0 && !running && <p className="banner ok" style={{ marginTop: 14 }}>Pekerjaan hari ini sudah tercatat.</p>}
        </>
      )}
    </div>
  );
}
