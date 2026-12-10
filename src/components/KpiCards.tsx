"use client";

import { useState } from "react";
import type { KpiKey, KpiRow } from "@/domain/report";
import { MONTHS_SHORT_ID } from "@/lib/time";
import { Dialog } from "./Dialog";

const h = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("id-ID");
const dayLabel = (date: string): string => `${Number(date.slice(8))} ${MONTHS_SHORT_ID[Number(date.slice(5, 7)) - 1]}`;

export interface KpiCard {
  key: KpiKey;
  /** Angka besar di kartu, sudah diformat. */
  n: string;
  /** Keterangan di bawah angka. */
  l: string;
  /** Judul jendela rincian. */
  title: string;
  /** Satuan jumlah di ringkasan jendela. */
  unit: "jam" | "pekerjaan";
  warn?: boolean;
}

/**
 * Kartu ringkasan Laporan Direksi. Tiap kartu bisa diklik: jendela rincian menampilkan pekerjaan-pekerjaan di balik angkanya,
 * dikelompokkan per pegawai. Daftarnya memakai penyaring yang sama dengan angka di kartu, jadi jumlahnya cocok.
 */
export function KpiCards({
  cards,
  details,
  period,
}: {
  cards: readonly KpiCard[];
  details: Readonly<Record<KpiKey, KpiRow[]>>;
  period: string;
}) {
  const [open, setOpen] = useState<KpiKey | null>(null);
  const card = cards.find((c) => c.key === open) ?? null;
  const rows = open ? details[open] : [];

  const people = new Map<string, KpiRow[]>();
  for (const r of rows) people.set(r.name, [...(people.get(r.name) ?? []), r]);
  const hoursOf = (list: readonly KpiRow[]): number => list.reduce((s, r) => s + (r.hours ?? 0), 0);

  return (
    <>
      <div className="kpis">
        {cards.map((c) => (
          <div
            key={c.key}
            className={`kpi click${c.warn ? " warn" : ""}`}
            role="button"
            tabIndex={0}
            aria-haspopup="dialog"
            aria-label={`${c.n} ${c.l}. Klik untuk melihat rincian.`}
            title="Klik untuk melihat rincian"
            onClick={() => setOpen(c.key)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setOpen(c.key);
              }
            }}
          >
            <div className="n">{c.n}</div>
            <div className="l">{c.l}</div>
          </div>
        ))}
      </div>

      <Dialog
        open={card !== null}
        onClose={() => setOpen(null)}
        title={card ? `${card.title}, ${period}` : ""}
        description={
          card
            ? card.unit === "jam"
              ? `${rows.length} pekerjaan, total ${h(hoursOf(rows))} jam.`
              : `${rows.length} pekerjaan${hoursOf(rows) > 0 ? `, total ${h(hoursOf(rows))} jam` : ""}.`
            : undefined
        }
        wide
        footer={<button className="btn" onClick={() => setOpen(null)}>Tutup</button>}
      >
        {rows.length === 0 ? (
          <p className="note">Belum ada pekerjaan untuk angka ini pada periode ini.</p>
        ) : (
          <div className="scroll" style={{ maxHeight: "60vh" }}>
            <table className="t kpi-detail">
              <thead>
                <tr><th>Tanggal</th><th>Kegiatan dan uraian</th><th>Status</th><th className="num">Jam</th></tr>
              </thead>
              <tbody>
                {[...people].map(([name, list]) => (
                  <PersonRows key={name} name={name} list={list} hours={hoursOf(list)} showNote={open === "delayed"} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Dialog>
    </>
  );
}

function PersonRows({ name, list, hours, showNote }: { name: string; list: readonly KpiRow[]; hours: number; showNote: boolean }) {
  return (
    <>
      <tr style={{ fontWeight: 700 }}>
        <td colSpan={3}>{name} <span className="sub">{list.length} pekerjaan</span></td>
        <td className="num">{hours > 0 ? h(hours) : ""}</td>
      </tr>
      {list.map((r) => (
        <tr key={r.id}>
          <td>{dayLabel(r.date)}</td>
          <td>
            <b style={{ fontWeight: 600 }}>{r.activity}</b>
            <span className="sub" style={{ display: "block" }}>{r.description}</span>
            {showNote && r.note && <span className="sub" style={{ display: "block" }}>Kendala: {r.note}</span>}
          </td>
          <td>{r.status}</td>
          <td className="num">{r.hours === null ? "" : h(r.hours)}</td>
        </tr>
      ))}
    </>
  );
}
