"use client";

import { Fragment, useState } from "react";
import type { GroupActivityDetail, GroupRow } from "@/domain/report";
import { MONTHS_SHORT_ID } from "@/lib/time";
import { GroupAxis, GroupBar, GroupChartLegend, groupScale } from "./GroupHoursChart";

const h = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("id-ID");
const dayLabel = (date: string): string => `${Number(date.slice(8))} ${MONTHS_SHORT_ID[Number(date.slice(5, 7)) - 1]}`;

function Chevron() {
  return (
    <svg className="chev" viewBox="0 0 16 16" width="16" height="16" aria-hidden>
      <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Tabel "Jam per kelompok kegiatan" yang bisa dibuka: kelompok, lalu kegiatan di dalamnya, lalu pekerjaan satu per satu.
 * Bawaannya tertutup; beberapa kelompok boleh terbuka bersamaan. Hanya tampilan layar: ekspor tidak berubah.
 */
export function GroupHoursTable({
  rows,
  details,
}: {
  rows: readonly GroupRow[];
  details: Readonly<Record<string, GroupActivityDetail[]>>;
}) {
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(new Set());
  const [openActs, setOpenActs] = useState<ReadonlySet<string>>(new Set());

  const toggle = (set: ReadonlySet<string>, key: string): Set<string> => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  };
  const scale = groupScale(rows);
  const allOpen = rows.length > 0 && rows.every((g) => openGroups.has(g.group));

  return (
    <section className="panel">
      <header>
        <h2>Jam per kelompok kegiatan</h2>
        <span className="head-tools no-print">
          <span className="note">Standar ABK dibaca dari Database (Laporan Direksi). Klik kelompok untuk melihat rinciannya.</span>
          <button
            type="button"
            className="btn small"
            onClick={() => {
              setOpenGroups(allOpen ? new Set() : new Set(rows.map((g) => g.group)));
              if (allOpen) setOpenActs(new Set());
            }}
          >
            {allOpen ? "Tutup semua" : "Buka semua"}
          </button>
        </span>
      </header>
      <div className="scroll">
        <table className="t groups">
          <thead>
            <tr>
              <th>Kelompok</th>
              <th className="num">Jam Div. Head</th>
              <th className="num">Jam Analyst</th>
              <th className="num">Total</th>
              <th className="num">Standar ABK Analyst / bulan</th>
              <th className="num">Selisih Analyst vs ABK</th>
              <th className="gcol">Grafik jam<GroupChartLegend /></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((g) => {
              const open = openGroups.has(g.group);
              const acts = details[g.group] ?? [];
              return (
                <Fragment key={g.group}>
                  <tr className={open ? "grp open" : "grp"} onClick={() => setOpenGroups(toggle(openGroups, g.group))}>
                    <td>
                      <button type="button" className="disclose" aria-expanded={open}>
                        <Chevron />
                        <span>{g.group}</span>
                      </button>
                    </td>
                    <td className="num">{h(g.head)}</td>
                    <td className="num">{h(g.analyst)}</td>
                    <td className="num">{h(g.total)}</td>
                    <td className="num">{g.abk === null ? "—" : h(g.abk)}</td>
                    <td className={`num ${g.gap !== null && g.gap < 0 ? "neg" : "pos"}`}>{g.gap === null ? "—" : h(g.gap)}</td>
                    <td className="gcol"><GroupBar row={g} scale={scale} /></td>
                  </tr>

                  {open && acts.length === 0 && (
                    <tr className="det empty">
                      <td colSpan={7}>
                        Belum ada pekerjaan di kelompok ini pada periode ini.
                        {g.abk !== null && g.abk > 0 && ` Standar ABK Analyst: ${h(g.abk)} jam per bulan.`}
                      </td>
                    </tr>
                  )}

                  {open &&
                    acts.map((a) => {
                      const key = `${g.group}||${a.activity}`;
                      const actOpen = openActs.has(key);
                      return (
                        <Fragment key={key}>
                          <tr className={actOpen ? "det act open" : "det act"} onClick={() => setOpenActs(toggle(openActs, key))}>
                            <td>
                              <button type="button" className="disclose" aria-expanded={actOpen}>
                                <Chevron />
                                <span>{a.activity}</span>
                                <span className="sub">{a.entries.length} pekerjaan</span>
                              </button>
                            </td>
                            <td className="num">{h(a.head)}</td>
                            <td className="num">{h(a.analyst)}</td>
                            <td className="num">{h(a.total)}</td>
                            <td />
                            <td />
                            <td />
                          </tr>
                          {actOpen &&
                            a.entries.map((e) => (
                              <tr key={e.id} className="det ent">
                                <td>
                                  <span className="sub">{dayLabel(e.date)} · {e.name}{e.status === "Tertunda" ? " · Tertunda" : ""}</span>
                                  <span className="desc">{e.description}</span>
                                </td>
                                <td className="num">{e.head ? h(e.hours) : ""}</td>
                                <td className="num">{e.head ? "" : h(e.hours)}</td>
                                <td className="num">{h(e.hours)}</td>
                                <td />
                                <td />
                                <td />
                              </tr>
                            ))}
                        </Fragment>
                      );
                    })}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="gaxis-row">
              <td colSpan={6} />
              <td className="gcol"><GroupAxis scale={scale} /></td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
