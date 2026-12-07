"use client";

import { useEffect, useState } from "react";
import { finishAction, startAction } from "@/app/actions";
import { formatClock, formatElapsed, jakartaNow } from "@/lib/time";
import { ActivitySelect, type ActivityOption } from "./ActivitySelect";
import type { ProgressUpdate } from "@/domain/progress";
import { Dialog, Field } from "./Dialog";
import { ProgressLog } from "./ProgressLog";
import { AddTodoDialog, TodoList, type TodoItem } from "./TodoPanel";
import { useRunner, useServerNow } from "./use-runner";

export interface RunningInfo {
  id: string;
  activity: string;
  description: string;
  date: string;
  startSecs: number;
  startedAt: number | null;
  progress: readonly ProgressUpdate[];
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
  todos,
  finishRequest,
}: {
  running: RunningInfo | null;
  activities: readonly ActivityOption[];
  /** Rencana kerja hari ini; tampil di panel ini supaya Mulai ada di satu tempat. */
  todos: readonly TodoItem[];
  serverEpoch: number;
  today: string;
  /** Opens the correction dialog for a task left running from an earlier day. */
  onCorrect: (id: string) => void;
  /** Dari tabel "Pekerjaan hari ini": membuka dialog Akhiri pekerjaan untuk pekerjaan yang berjalan. */
  finishRequest?: { nonce: number } | null;
}) {
  const now = useServerNow(serverEpoch);
  const start = useRunner();
  const finish = useRunner();
  const [activity, setActivity] = useState("");
  const [description, setDescription] = useState("");
  // Rencana yang dipilih dari menu Kegiatan; ikut terkirim agar rencana itu ditandai Berjalan.
  const [todoId, setTodoId] = useState<string | undefined>(undefined);
  // Judul rencana di luar agenda yang diketik langsung di menu Kegiatan (tidak ada di daftar).
  const [customTitle, setCustomTitle] = useState("");
  const adhoc = activities.filter((a) => a.group.startsWith("9"));
  const adhocActivity = (adhoc.find((a) => a.code === "X04") ?? adhoc[0])?.name ?? "";
  const [finishing, setFinishing] = useState(false);
  const [status, setStatus] = useState<"Selesai" | "Tertunda">("Selesai");
  const [note, setNote] = useState("");
  const [finalText, setFinalText] = useState("");
  const [addOpen, setAddOpen] = useState(false);

  useEffect(() => {
    if (!finishRequest || !running || running.date !== today) return;
    finish.clear();
    setFinalText(running.description);
    setFinishing(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finishRequest]);

  const plan = (
    <div className="plan">
      <div className="plan-head">
        <h3>Rencana Kerja Diluar Agenda</h3>
        <button className="btn small" onClick={() => setAddOpen(true)}>
          Tambah rencana
        </button>
      </div>
      <TodoList todos={todos} today={today} busy={running !== null} />
    </div>
  );
  const addDialog = <AddTodoDialog open={addOpen} onClose={() => setAddOpen(false)} activities={activities} today={today} />;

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

        {!stale && (
          <ProgressLog entryId={running.id} entryDate={running.date} items={running.progress} canAdd canChange title={`${running.activity}: ${running.description}`} />
        )}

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
              Akhiri pekerjaan
            </button>
          </div>
        )}
        {plan}
      </section>
        {addDialog}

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
    <>
    <section className="deck" aria-label="Mulai pekerjaan">
      <h2>Mulai pekerjaan</h2>
      <div className="clock" aria-hidden>
        {formatClock(jakartaNow(now).secs, true)}
      </div>
      <p className="sub" style={{ marginBottom: 16 }}>
        Jam mulai dicatat otomatis saat Anda menekan tombol.
      </p>
      <Field label="Kegiatan" error={start.errors.activity}>
        <ActivitySelect
          value={activity}
          display={customTitle ? `Di luar agenda: ${customTitle}` : undefined}
          onChange={(v) => { setActivity(v); setTodoId(undefined); setCustomTitle(""); }}
          onAddCustom={(title) => { setActivity(adhocActivity); setDescription(title); setTodoId(undefined); setCustomTitle(title); }}
          options={activities}
        />
      </Field>
      <Field label="Uraian pekerjaan" error={start.errors.description}>
        <input
          value={description}
          maxLength={500}
          placeholder="Contoh: Cek 14 laporan baru, 2 dieskalasi ke CGK"
          onChange={(e) => setDescription(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !start.pending) {
              start.run(() => startAction({ activity, description, todoId }), () => { setDescription(""); setTodoId(undefined); setCustomTitle(""); });
            }
          }}
        />
      </Field>
      {start.errors.form && <p className="err" role="alert" style={{ marginBottom: 10 }}>{start.errors.form}</p>}
      <button
        className="btn go big"
        disabled={start.pending}
        onClick={() => start.run(() => startAction({ activity, description, todoId }), () => { setDescription(""); setTodoId(undefined); setCustomTitle(""); })}
      >
        {start.pending ? "Memulai…" : "Mulai"}
      </button>
      {plan}
    </section>
    {addDialog}
    </>
  );
}
