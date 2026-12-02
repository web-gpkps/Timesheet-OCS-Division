"use client";

import { useState } from "react";
import { addTodoAction, cancelTodoAction, startAction } from "@/app/actions";
import { formatDateShort } from "@/lib/time";
import { ActivitySelect, type ActivityOption } from "./ActivitySelect";
import { Dialog, Field } from "./Dialog";
import { useRunner } from "./use-runner";

export interface TodoItem {
  id: string;
  date: string;
  activity: string;
  description: string;
  status: "Belum" | "Berjalan" | "Selesai" | "Batal";
}

/** Today's plan. Each item can be started with one click, which opens a timed entry. */
export function TodoPanel({
  todos,
  activities,
  today,
  busy,
}: {
  todos: readonly TodoItem[];
  activities: readonly ActivityOption[];
  today: string;
  /** A task is already running, so nothing else can be started. */
  busy: boolean;
}) {
  const add = useRunner();
  const act = useRunner();
  const [open, setOpen] = useState(false);
  const [activity, setActivity] = useState("");
  const [description, setDescription] = useState("");
  const [forDate, setForDate] = useState(today);
  const [actingId, setActingId] = useState<string | null>(null);

  const visible = todos.filter((t) => t.status !== "Batal");
  const waiting = visible.filter((t) => t.status === "Belum" || t.status === "Berjalan");
  const doneCount = visible.filter((t) => t.status === "Selesai").length;

  return (
    <section className="panel" aria-label="Rencana kerja">
      <header>
        <h2>Rencana kerja</h2>
        <button className="btn small" onClick={() => { add.clear(); setForDate(today); setOpen(true); }}>
          Tambah rencana
        </button>
      </header>

      {visible.length === 0 ? (
        <div className="empty">
          <b>Belum ada rencana untuk hari ini.</b>
          Tulis apa yang akan dikerjakan, lalu mulai satu per satu. Waktu tiap pekerjaan akan terhitung
          sendiri.
        </div>
      ) : (
        <ul className="todo">
          {[...waiting, ...visible.filter((t) => t.status === "Selesai")].map((t) => (
            <li key={t.id} className={t.status === "Selesai" ? "done" : ""}>
              <div className="txt">
                <b>{t.description}</b>
                <span>
                  {t.activity}
                  {t.date !== today ? ` · rencana ${formatDateShort(t.date)}` : ""}
                </span>
              </div>
              {t.status === "Belum" && (
                <>
                  <button
                    className="btn small go"
                    disabled={busy || act.pending}
                    title={busy ? "Selesaikan pekerjaan yang sedang berjalan dulu" : undefined}
                    onClick={() => {
                      setActingId(t.id);
                      act.run(() => startAction({ activity: t.activity, description: t.description, todoId: t.id }));
                    }}
                  >
                    Mulai
                  </button>
                  <button
                    className="btn small"
                    disabled={act.pending}
                    aria-label={`Batalkan rencana ${t.description}`}
                    onClick={() => {
                      setActingId(t.id);
                      act.run(() => cancelTodoAction(t.id));
                    }}
                  >
                    Batal
                  </button>
                </>
              )}
              {t.status === "Berjalan" && <span className="mark proses">Berjalan</span>}
              {t.status === "Selesai" && <span className="mark selesai">Selesai</span>}
            </li>
          ))}
        </ul>
      )}
      {act.errors.form && actingId && (
        <p className="err" role="alert" style={{ padding: "0 18px 14px" }}>{act.errors.form}</p>
      )}
      {visible.length > 0 && (
        <p className="note" style={{ padding: "0 18px 14px" }}>
          {doneCount} dari {visible.length} rencana selesai.
        </p>
      )}

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Tambah rencana"
        description="Rencana tidak menghitung jam. Jam baru terhitung saat Anda menekan Mulai."
        footer={
          <>
            <button className="btn" onClick={() => setOpen(false)}>Tutup</button>
            <button
              className="btn go"
              disabled={add.pending}
              onClick={() =>
                add.run(
                  () => addTodoAction({ date: forDate, activity, description }),
                  () => { setDescription(""); setOpen(false); },
                )
              }
            >
              {add.pending ? "Menyimpan…" : "Simpan rencana"}
            </button>
          </>
        }
      >
        <Field label="Untuk tanggal" error={add.errors.date}>
          <input type="date" value={forDate} min={today} onChange={(e) => setForDate(e.target.value)} />
        </Field>
        <Field label="Kegiatan" error={add.errors.activity}>
          <ActivitySelect value={activity} onChange={setActivity} options={activities} />
        </Field>
        <Field label="Apa yang akan dikerjakan" error={add.errors.description}>
          <textarea value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        {add.errors.form && <p className="err" role="alert">{add.errors.form}</p>}
      </Dialog>
    </section>
  );
}
