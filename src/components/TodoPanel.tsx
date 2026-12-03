"use client";

import { useEffect, useId, useRef, useState } from "react";
import { addTodoAction, cancelTodoAction, startAction } from "@/app/actions";
import { MAX_PLAN_DAYS_AHEAD } from "@/domain/validate";
import { addDays, formatDateShort } from "@/lib/time";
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

/**
 * Today's plan, plus a compact list of plans dated later. Each of today's items can be
 * started with one click, which opens a timed entry; a plan can be cancelled after one
 * inline confirmation.
 */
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
  const busyHintId = useId();
  const [open, setOpen] = useState(false);
  const [activity, setActivity] = useState("");
  const [description, setDescription] = useState("");
  const [forDate, setForDate] = useState(today);
  const [actingId, setActingId] = useState<string | null>(null);
  const [actingKind, setActingKind] = useState<"start" | "cancel">("start");
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  // Tombol Batal yang harus kembali difokuskan setelah "Tidak" (tombolnya sempat diganti konfirmasi).
  const restoreFocus = useRef<string | null>(null);

  useEffect(() => {
    if (confirmId !== null || !restoreFocus.current) return;
    document.getElementById(restoreFocus.current)?.focus();
    restoreFocus.current = null;
  }, [confirmId]);

  const visible = todos.filter((t) => t.status !== "Batal" && t.date <= today);
  const waiting = visible.filter((t) => t.status === "Belum" || t.status === "Berjalan");
  const doneCount = visible.filter((t) => t.status === "Selesai").length;
  const upcoming = todos
    .filter((t) => t.status === "Belum" && t.date > today)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  // Galat aksi baris tampil di barisnya. Bila barisnya sudah hilang dari daftar (mis. rencana
  // dihapus dari perangkat lain), galat tetap harus terlihat, jadi jatuh ke bawah daftar.
  const actErrors = Object.values(act.errors);
  const listed = new Set([...visible, ...upcoming].map((t) => t.id));
  const rowErrors = (id: string) =>
    actingId === id && actErrors.length > 0
      ? actErrors.map((message) => (
          <p key={message} className="err row-err" role="alert">{message}</p>
        ))
      : null;
  const orphanErrors = actErrors.length > 0 && (actingId === null || !listed.has(actingId));

  const startPlan = (t: TodoItem) => {
    setConfirmId(null);
    setActingId(t.id);
    setActingKind("start");
    act.run(
      () => startAction({ activity: t.activity, description: t.description, todoId: t.id }),
      undefined,
      { success: `Pekerjaan dimulai: ${t.activity}.`, refreshOnError: true, refresh: false },
    );
  };

  const cancelPlan = (t: TodoItem) => {
    setActingId(t.id);
    setActingKind("cancel");
    act.run(
      () => cancelTodoAction(t.id),
      () => { setConfirmId(null); addButton.current?.focus(); },
      { success: `Rencana dibatalkan: ${t.activity}.`, refreshOnError: true, refresh: false },
    );
  };

  const keepPlan = (t: TodoItem) => {
    restoreFocus.current = `batal-${t.id}`;
    setConfirmId(null);
  };

  const cancelControl = (t: TodoItem) => {
    if (confirmId !== t.id) {
      return (
        <button
          id={`batal-${t.id}`}
          className="btn small"
          disabled={act.pending}
          aria-label={`Batalkan rencana ${t.description}`}
          onClick={() => { act.clear(); setConfirmId(t.id); }}
        >
          Batal
        </button>
      );
    }
    const cancelling = act.pending && actingId === t.id && actingKind === "cancel";
    return (
      <div
        className="confirm"
        role="group"
        aria-label={`Konfirmasi batalkan rencana ${t.description}`}
        onKeyDown={(e) => { if (e.key === "Escape" && !act.pending) keepPlan(t); }}
      >
        <span>Batalkan rencana ini?</span>
        <button className="btn small danger" disabled={act.pending} onClick={() => cancelPlan(t)}>
          {cancelling ? "Membatalkan…" : "Ya, batalkan"}
        </button>
        {/* Fokus ke pilihan yang aman: Enter yang tak sengaja tidak membatalkan apa pun. */}
        <button className="btn small" autoFocus disabled={act.pending} onClick={() => keepPlan(t)}>
          Tidak
        </button>
      </div>
    );
  };

  return (
    <section className="panel" aria-label="Rencana kerja">
      <header>
        <h2>Rencana kerja</h2>
        <button
          ref={addButton}
          className="btn small"
          onClick={() => { add.clear(); setForDate(today); setOpen(true); }}
        >
          Tambah rencana
        </button>
      </header>

      {busy && visible.some((t) => t.status === "Belum") && (
        <p className="note todo-hint" id={busyHintId}>
          Selesaikan pekerjaan yang sedang berjalan dulu untuk memulai rencana.
        </p>
      )}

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
              {t.status === "Belum" && confirmId !== t.id && (
                <button
                  className="btn small go"
                  disabled={busy || act.pending}
                  aria-describedby={busy ? busyHintId : undefined}
                  onClick={() => startPlan(t)}
                >
                  {act.pending && actingId === t.id && actingKind === "start" ? "Memulai…" : "Mulai"}
                </button>
              )}
              {t.status === "Belum" && cancelControl(t)}
              {t.status === "Berjalan" && <span className="mark proses">Berjalan</span>}
              {t.status === "Selesai" && <span className="mark selesai">Selesai</span>}
              {rowErrors(t.id)}
            </li>
          ))}
        </ul>
      )}

      {visible.length > 0 && (
        <p className="note" style={{ padding: "0 18px 14px" }}>
          {doneCount} dari {visible.length} rencana selesai.
        </p>
      )}

      {upcoming.length > 0 && (
        <div className="upcoming">
          <h3>Rencana mendatang</h3>
          <ul className="todo">
            {upcoming.map((t) => (
              <li key={t.id}>
                <div className="txt">
                  <b>{t.description}</b>
                  <span>
                    <time dateTime={t.date}>{formatDateShort(t.date)}</time> · {t.activity}
                  </span>
                </div>
                {cancelControl(t)}
                {rowErrors(t.id)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {orphanErrors && (
        <div style={{ padding: "0 18px 14px" }}>
          {actErrors.map((message) => (
            <p key={message} className="err" role="alert">{message}</p>
          ))}
        </div>
      )}

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Tambah rencana"
        description={`Rencana muncul di daftar pada tanggalnya dan bisa dibuat sampai ${MAX_PLAN_DAYS_AHEAD} hari ke depan. Jam baru terhitung saat Anda menekan Mulai.`}
        footer={
          <>
            <button className="btn" onClick={() => setOpen(false)} disabled={add.pending}>Tutup</button>
            <button
              className="btn go"
              disabled={add.pending}
              onClick={() =>
                add.run(
                  () => addTodoAction({ date: forDate, activity, description }),
                  () => { setActivity(""); setDescription(""); setOpen(false); },
                  {
                    success: forDate === today ? "Rencana tersimpan untuk hari ini." : `Rencana tersimpan untuk ${formatDateShort(forDate)}.`,
                    refreshOnError: true,
                    refresh: false,
                  },
                )
              }
            >
              {add.pending ? "Menyimpan…" : "Simpan rencana"}
            </button>
          </>
        }
      >
        <Field label="Untuk tanggal" error={add.errors.date} hint={`Paling lambat ${MAX_PLAN_DAYS_AHEAD} hari dari hari ini.`}>
          <input
            type="date"
            value={forDate}
            min={today}
            max={addDays(today, MAX_PLAN_DAYS_AHEAD)}
            onChange={(e) => setForDate(e.target.value)}
          />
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
