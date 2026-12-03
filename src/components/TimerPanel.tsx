"use client";

import { useState } from "react";
import { finishAction, startAction } from "@/app/actions";
import { durationHours, formatClock, formatElapsed, formatHours, jakartaNow } from "@/lib/time";
import { ActivitySelect, type ActivityOption } from "./ActivitySelect";
import { Dialog, Field } from "./Dialog";
import { ElapsedClock, WallClock, elapsedMs, useServerClock } from "./Elapsed";
import { useRunner } from "./use-runner";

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
  const serverNow = useServerClock(serverEpoch);
  const start = useRunner();
  const finish = useRunner();
  const [activity, setActivity] = useState("");
  const [description, setDescription] = useState("");
  const [finishing, setFinishing] = useState(false);
  const [status, setStatus] = useState<"Selesai" | "Tertunda">("Selesai");
  const [note, setNote] = useState("");
  const [finalText, setFinalText] = useState("");
  // Lama berjalan saat dialog dibuka; jam yang berdetak tidak ikut ke dalam dialog.
  const [elapsedAtOpen, setElapsedAtOpen] = useState(0);

  const submitStart = () =>
    start.run(() => startAction({ activity, description }), () => setDescription(""), {
      success: `Pekerjaan dimulai: ${activity}.`,
      refreshOnError: true,
      refresh: false,
    });

  if (running) {
    const stale = running.date !== today;

    return (
      <>
      <section className="deck live" aria-label="Pekerjaan berjalan">
        <h2>
          <span className="pulse" aria-hidden />
          Sedang dikerjakan
        </h2>
        <ElapsedClock serverEpoch={serverEpoch} running={running} stale={stale} />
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
            <button
              className="btn stop big"
              onClick={() => {
                finish.clear();
                setFinalText(running.description);
                setElapsedAtOpen(elapsedMs(running, serverNow()));
                setFinishing(true);
              }}
            >
              Selesai
            </button>
          </div>
        )}
      </section>

        <Dialog
          open={finishing}
          onClose={() => setFinishing(false)}
          title="Akhiri pekerjaan"
          description={`${running.activity}, berjalan ${formatElapsed(elapsedAtOpen)}`}
          footer={
            <>
              <button className="btn" onClick={() => setFinishing(false)} disabled={finish.pending}>
                Kembali bekerja
              </button>
              <button
                className="btn go"
                disabled={finish.pending}
                onClick={() => {
                  // Perkiraan di klien; jam selesai yang sah dicatat server.
                  const took = formatHours(durationHours(running.startSecs, jakartaNow(serverNow()).secs));
                  finish.run(
                    () => finishAction(running.id, { status, note, description: finalText }),
                    () => { setFinishing(false); setNote(""); setStatus("Selesai"); },
                    {
                      success: status === "Tertunda" ? `Pekerjaan ditandai tertunda, ${took}.` : `Pekerjaan selesai, ${took}.`,
                      refreshOnError: true,
                      refresh: false,
                    },
                  );
                }}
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
      <WallClock serverEpoch={serverEpoch} />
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
            // Enter yang menutup komposisi IME (Jepang, Mandarin, Korea) bukan perintah Mulai.
            // Safari melaporkannya dengan isComposing=false tetapi keyCode 229.
            if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229 && !start.pending) submitStart();
          }}
        />
      </Field>
      {start.errors.form && <p className="err" role="alert" style={{ marginBottom: 10 }}>{start.errors.form}</p>}
      <button
        className="btn go big"
        disabled={start.pending}
        onClick={submitStart}
      >
        {start.pending ? "Memulai…" : "Mulai"}
      </button>
    </section>
  );
}
