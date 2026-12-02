"use client";

import { useState } from "react";
import { finishAction, startAction } from "@/app/actions";
import { formatClock, formatElapsed, jakartaNow } from "@/lib/time";
import { ActivitySelect, type ActivityOption } from "./ActivitySelect";
import { Dialog, Field } from "./Dialog";
import { useRunner, useServerNow } from "./use-runner";

export interface RunningInfo {
  id: string;
  activity: string;
  description: string;
  date: string;
  startSecs: number;
  startedAt: number | null;
}

/**
 * The clock. Pressing Mulai makes the server stamp the start time, and pressing Selesai
 * stamps the end, so the measured time is the real time — nobody types it in.
 */
export function TimerPanel({
  running,
  activities,
  serverEpoch,
  today,
  onCorrect,
}: {
  running: RunningInfo | null;
  activities: readonly ActivityOption[];
  serverEpoch: number;
  today: string;
  /** Opens the correction dialog for a task left running from an earlier day. */
  onCorrect: (id: string) => void;
}) {
  const now = useServerNow(serverEpoch);
  const start = useRunner();
  const finish = useRunner();
  const [activity, setActivity] = useState("");
  const [description, setDescription] = useState("");
  const [finishing, setFinishing] = useState(false);
  const [status, setStatus] = useState<"Selesai" | "Tertunda">("Selesai");
  const [note, setNote] = useState("");
  const [finalText, setFinalText] = useState("");

  if (running) {
    const stale = running.date !== today;
    const elapsedMs = running.startedAt !== null
      ? now - running.startedAt
      : Math.max(0, (jakartaNow(now).secs - running.startSecs) * 1000);

    return (
      <>
      <section className="deck live" aria-label="Pekerjaan berjalan">
        <h2>
          <span className="pulse" aria-hidden />
          Sedang dikerjakan
        </h2>
        <div className="clock" role="timer" aria-live="off">
          {stale ? "--:--:--" : formatElapsed(elapsedMs)}
        </div>
        <p className="what">{running.activity}</p>
        <p className="sub">
          {running.description} · mulai {formatClock(running.startSecs)}
        </p>

        {stale ? (
          <div style={{ marginTop: 16 }}>
            <p className="err" style={{ marginBottom: 10 }}>
              Pekerjaan ini dimulai di hari sebelumnya dan belum ditutup. Isi jam selesai yang
              sebenarnya lewat Koreksi.
            </p>
            <button className="btn stop big" onClick={() => onCorrect(running.id)}>
              Koreksi jam selesai
            </button>
          </div>
        ) : (
          <div style={{ marginTop: 18 }}>
            <button className="btn stop big" onClick={() => { finish.clear(); setFinalText(running.description); setFinishing(true); }}>
              Selesai
            </button>
          </div>
        )}
      </section>

        <Dialog
          open={finishing}
          onClose={() => setFinishing(false)}
          title="Akhiri pekerjaan"
          description={`${running.activity}, berjalan ${formatElapsed(elapsedMs)}`}
          footer={
            <>
              <button className="btn" onClick={() => setFinishing(false)} disabled={finish.pending}>
                Kembali bekerja
              </button>
              <button
                className="btn go"
                disabled={finish.pending}
                onClick={() =>
                  finish.run(
                    () => finishAction(running.id, { status, note, description: finalText }),
                    () => { setFinishing(false); setNote(""); setStatus("Selesai"); },
                  )
                }
              >
                {finish.pending ? "Menyimpan…" : "Simpan dan hentikan jam"}
              </button>
            </>
          }
        >
          <div className="seg-pick" role="radiogroup" aria-label="Hasil pekerjaan" style={{ marginBottom: 14 }}>
            {(["Selesai", "Tertunda"] as const).map((value) => (
              <label key={value}>
                <input type="radio" name="hasil" checked={status === value} onChange={() => setStatus(value)} />
                {value}
              </label>
            ))}
          </div>
          <Field label="Uraian / output" error={finish.errors.description}>
            <textarea value={finalText} onChange={(e) => setFinalText(e.target.value)} />
          </Field>
          <Field
            label={status === "Tertunda" ? "Kendala (wajib)" : "Catatan (opsional)"}
            error={finish.errors.note}
          >
            <textarea value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {finish.errors.status && <p className="err">{finish.errors.status}</p>}
          {finish.errors.form && <p className="err" role="alert">{finish.errors.form}</p>}
          <p className="note" style={{ marginBottom: 12 }}>
            Jam selesai dicatat otomatis saat Anda menyimpan. Bukti (link, foto, atau dokumen)
            bisa ditambahkan dari daftar pekerjaan.
          </p>
        </Dialog>
      </>
    );
  }

  return (
    <section className="deck" aria-label="Mulai pekerjaan">
      <h2>Mulai pekerjaan</h2>
      <div className="clock" aria-hidden>
        {formatClock(jakartaNow(now).secs, true)}
      </div>
      <p className="sub" style={{ marginBottom: 16 }}>
        Jam mulai dicatat otomatis saat Anda menekan tombol.
      </p>
      <Field label="Kegiatan" error={start.errors.activity}>
        <ActivitySelect value={activity} onChange={setActivity} options={activities} />
      </Field>
      <Field label="Uraian pekerjaan" error={start.errors.description}>
        <input
          value={description}
          maxLength={500}
          placeholder="Contoh: Cek 14 laporan baru, 2 dieskalasi ke CGK"
          onChange={(e) => setDescription(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !start.pending) {
              start.run(() => startAction({ activity, description }), () => setDescription(""));
            }
          }}
        />
      </Field>
      {start.errors.form && <p className="err" role="alert" style={{ marginBottom: 10 }}>{start.errors.form}</p>}
      <button
        className="btn go big"
        disabled={start.pending}
        onClick={() => start.run(() => startAction({ activity, description }), () => setDescription(""))}
      >
        {start.pending ? "Memulai…" : "Mulai"}
      </button>
    </section>
  );
}
