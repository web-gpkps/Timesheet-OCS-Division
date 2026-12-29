"use client";

import { useState } from "react";
import { breakWindow, spansAroundBreak } from "@/domain/break-time";
import { shortNames } from "@/lib/names";
import { formatClock, formatHours, jakartaNow } from "@/lib/time";
import { useServerNow } from "./use-runner";

export interface RibbonSegment {
  id: string;
  activity: string;
  description: string;
  startSecs: number;
  endSecs: number | null;
  kind: "Rencana kerja" | "Di luar rencana" | "Tidak bekerja";
  running: boolean;
}

export interface RibbonLane {
  name: string;
  jabatan: string;
  segments: RibbonSegment[];
}

const DAY = 86_400;

/** Jenis pekerjaan dalam kata: warna dan tekstur di garis waktu bukan satu-satunya penanda. */
const KIND_LABEL: Record<RibbonSegment["kind"], string> = {
  "Rencana kerja": "Rencana kerja",
  "Di luar rencana": "Di luar rencana",
  "Tidak bekerja": "Cuti / izin / sakit",
};

/**
 * One strip per person across the working day, like a gate-occupancy board: each block is a
 * piece of work, the amber block is running right now, and the red line is the clock.
 * Each block is a button: focusing or tapping it shows its details under the strips, since a
 * tooltip is out of reach on touch screens and for keyboards.
 */
export function Ribbon({
  lanes,
  serverEpoch,
  isToday,
  date,
  viewerName,
}: {
  lanes: readonly RibbonLane[];
  serverEpoch: number;
  isToday: boolean;
  /** Tanggal yang digambar; menentukan jam istirahatnya (Senin-Kamis 12.00-13.00, Jumat 11.30-13.30). */
  date: string;
  /** Lajur milik penampil diberi tanda "(Anda)". */
  viewerName: string;
}) {
  const now = useServerNow(serverEpoch, 15_000);
  const nowSecs = jakartaNow(now).secs;
  const [picked, setPicked] = useState<string | null>(null);
  const labels = shortNames(lanes.map((l) => l.name));

  // Window: 07:00–17:00 at least, widened to fit everything recorded (and "now" today).
  const all = lanes.flatMap((l) => l.segments);
  let from = 7;
  let to = 17;
  for (const s of all) {
    from = Math.min(from, Math.floor(s.startSecs / 3600));
    const end = s.endSecs ?? Math.max(nowSecs, s.startSecs);
    to = Math.max(to, Math.ceil((end < s.startSecs ? DAY : end) / 3600));
  }
  if (isToday) to = Math.max(to, Math.min(24, Math.ceil(nowSecs / 3600) + 1));
  from = Math.max(0, from);
  to = Math.min(24, Math.max(to, from + 4));
  const cols = to - from;
  const span = cols * 3600;
  const pct = (secs: number) => `${(Math.min(Math.max(secs - from * 3600, 0), span) / span) * 100}%`;
  const endOf = (s: RibbonSegment) =>
    s.endSecs === null ? Math.max(nowSecs, s.startSecs + 60) : s.endSecs < s.startSecs ? DAY : s.endSecs;
  // Khusus tampilan: pekerjaan yang melewati jam istirahat digambar terputus (jeda di rentang istirahat). Data dan jamnya tidak berubah;
  // jam istirahat sudah tidak dihitung di lama kerja. Hari tidak masuk tetap utuh, begitu juga pekerjaan yang seluruhnya jatuh di istirahat.
  const rest = breakWindow(date);
  const piecesOf = (s: RibbonSegment): [number, number][] =>
    s.kind === "Tidak bekerja" ? [[s.startSecs, endOf(s)]] : spansAroundBreak(date, s.startSecs, endOf(s));
  const detail = (s: RibbonSegment) =>
    `${s.activity}: ${s.description}. ${formatClock(s.startSecs)}–${s.endSecs === null ? "berjalan" : formatClock(s.endSecs)}${
      s.endSecs === null ? "" : `, ${formatHours((endOf(s) - s.startSecs) / 3600)}`
    }. ${s.running ? "Sedang berjalan" : KIND_LABEL[s.kind]}.${piecesOf(s).length > 1 || (rest && s.kind !== "Tidak bekerja" && endOf(s) > rest.start && s.startSecs < rest.end) ? " Jam istirahat tidak dihitung." : ""}`;
  const pickedLane = lanes.find((l) => l.segments.some((s) => s.id === picked));
  const pickedSeg = pickedLane?.segments.find((s) => s.id === picked);
  const step = cols > 14 ? 2 : 1;
  const ticks = Array.from({ length: cols + 1 }, (_, i) => from + i).filter((h, i) => i % step === 0);

  return (
    <div className="ribbon" role="group" aria-label="Garis waktu pekerjaan hari ini">
      <div className="axis" aria-hidden>
        <span />
        <div className="track">
          {ticks.map((h) => (
            <span key={h} className="tick" style={{ left: pct(h * 3600) }}>
              {String(h).padStart(2, "0")}
            </span>
          ))}
        </div>
      </div>

      {lanes.map((lane) => {
        const short = labels.get(lane.name) ?? lane.name;
        const mine = lane.name === viewerName;
        return (
          <div className="lane" key={lane.name} role="group" aria-label={`Lajur ${lane.name}${mine ? " (Anda)" : ""}, ${lane.jabatan}`}>
            <div className="who-l" aria-hidden>
              {short}
              {mine && <em className="me"> (Anda)</em>}
              <small>{lane.jabatan.replace("Customer Service ", "")}</small>
            </div>
            <div className="track">
              <div className="strip">
                {Array.from({ length: cols - 1 }, (_, i) => (
                  <span key={i} className="gl" style={{ left: `${((i + 1) / cols) * 100}%` }} aria-hidden />
                ))}
                {lane.segments.flatMap((s) => {
                  const cls = s.running ? "run" : s.kind === "Di luar rencana" ? "adhoc" : s.kind === "Tidak bekerja" ? "leave" : "";
                  return piecesOf(s).map(([from, until], i) => {
                    const left = pct(from);
                    const width = `calc(${pct(until)} - ${left})`;
                    return (
                      <button
                        type="button"
                        key={`${s.id}:${i}`}
                        className={`seg ${cls}${picked === s.id ? " picked" : ""}`}
                        style={{ left, width }}
                        // Potongan sesudah jeda hanya gambar: satu blok tetap satu tombol bagi pembaca layar dan papan ketik.
                        {...(i === 0 ? { "aria-label": detail(s) } : { "aria-hidden": true, tabIndex: -1 })}
                        onFocus={() => setPicked(s.id)}
                        onClick={() => setPicked(s.id)}
                      >
                        {s.activity}
                      </button>
                    );
                  });
                })}
                {isToday && nowSecs >= from * 3600 && nowSecs <= to * 3600 && (
                  <span className="now" style={{ left: pct(nowSecs) }} aria-hidden />
                )}
              </div>
            </div>
          </div>
        );
      })}

      <p className="ribbon-info">
        {pickedSeg && pickedLane ? (
          <>
            {lanes.length > 1 && (
              <b>{labels.get(pickedLane.name)}{pickedLane.name === viewerName ? " (Anda)" : ""} · </b>
            )}
            {detail(pickedSeg)}
          </>
        ) : (
          <span className="note">Sentuh atau fokuskan satu blok untuk melihat detailnya.</span>
        )}
      </p>

      <ul className="legend" aria-label="Keterangan blok">
        <li><i className="k-plan" aria-hidden />Rencana kerja</li>
        <li><i className="k-adhoc" aria-hidden />Di luar rencana</li>
        <li><i className="k-leave" aria-hidden />Cuti / izin / sakit</li>
        <li><i className="k-run" aria-hidden />Sedang berjalan</li>
      </ul>
    </div>
  );
}
