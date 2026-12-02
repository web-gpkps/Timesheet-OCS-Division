"use client";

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

/**
 * One strip per person across the working day, like a gate-occupancy board: each block is a
 * piece of work, the amber block is running right now, and the red line is the clock.
 */
export function Ribbon({
  lanes,
  serverEpoch,
  isToday,
}: {
  lanes: readonly RibbonLane[];
  serverEpoch: number;
  isToday: boolean;
}) {
  const now = useServerNow(serverEpoch, 15_000);
  const nowSecs = jakartaNow(now).secs;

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

      {lanes.map((lane) => (
        <div className="lane" key={lane.name}>
          <div className="who-l">
            {lane.name.split(" ")[0]}
            <small>{lane.jabatan.replace("Customer Service ", "")}</small>
          </div>
          <div className="track">
            <div className="strip">
              {Array.from({ length: cols - 1 }, (_, i) => (
                <span key={i} className="gl" style={{ left: `${((i + 1) / cols) * 100}%` }} aria-hidden />
              ))}
              {lane.segments.map((s) => {
                const end = s.endSecs === null ? Math.max(nowSecs, s.startSecs + 60) : s.endSecs < s.startSecs ? DAY : s.endSecs;
                const left = pct(s.startSecs);
                const width = `calc(${pct(end)} - ${left})`;
                const label = `${s.activity}: ${s.description} (${formatClock(s.startSecs)}–${s.endSecs === null ? "berjalan" : formatClock(s.endSecs)}${
                  s.endSecs === null ? "" : `, ${formatHours((end - s.startSecs) / 3600)}`
                })`;
                const cls = s.running ? "run" : s.kind === "Di luar rencana" ? "adhoc" : s.kind === "Tidak bekerja" ? "leave" : "";
                return (
                  <span key={s.id} className={`seg ${cls}`} style={{ left, width }} title={label} aria-label={label}>
                    {s.activity}
                  </span>
                );
              })}
              {isToday && nowSecs >= from * 3600 && nowSecs <= to * 3600 && (
                <span className="now" style={{ left: pct(nowSecs) }} aria-hidden />
              )}
            </div>
          </div>
        </div>
      ))}

      <div className="legend" aria-hidden>
        <span><i style={{ background: "var(--green)" }} />Rencana kerja</span>
        <span><i style={{ background: "var(--slate)" }} />Di luar rencana</span>
        <span><i style={{ background: "#9aa9a6" }} />Cuti / izin / sakit</span>
        <span><i style={{ background: "var(--amber)" }} />Sedang berjalan</span>
      </div>
    </div>
  );
}
