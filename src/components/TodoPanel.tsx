"use client";

import { useEffect, useId, useRef, useState } from "react";
import { addAndStartTodoAction, addTodoAction, cancelTodoAction, startAction } from "@/app/actions";
import { MAX_PLAN_DAYS_AHEAD } from "@/domain/validate";
import { addDays, formatDateShort } from "@/lib/time";
import { ActivitySelect, type ActivityOption } from "./ActivitySelect";
import { Dialog, Field } from "./Dialog";
import { scrollToTimerOnPhone } from "@/lib/scroll-timer";
import { useRunner } from "./use-runner";

export interface TodoItem {
  id: string;
  date: string;
  activity: string;
  description: string;
  status: "Belum" | "Berjalan" | "Selesai" | "Batal";
  /** Berasal dari pekerjaan yang diputuskan Tertunda: ditandai menonjol sampai selesai. */
  tertunda?: boolean;
  /** Pekerjaan (timer) yang sedang berjalan untuk rencana ini; ada hanya saat status Berjalan. */
  entryId?: string;
}

/** Rencana yang masih menunggu atau berjalan (dipakai untuk hitungan di tab). */
export function waitingTodos(todos: readonly TodoItem[]): TodoItem[] {
  return todos.filter((t) => t.status === "Belum" || t.status === "Berjalan");
}

/**
 * Today's plan, plus a compact list of plans dated later. Each of today's items can be
 * started with one click, which opens a timed entry; a plan can be cancelled after one
 * inline confirmation.
 */
export function TodoList({
  todos,
  today,
  busy,
  runningIds = [],
  selectedId = null,
  onSelect,
  pickedPlanId = null,
  onPickPlan,
}: {
  todos: readonly TodoItem[];
  today: string;
  /** A task is already running, so nothing else can be started. */
  busy: boolean;
  /** Pekerjaan berjalan milik sendiri; kartu rencana Berjalan yang cocok bisa diklik untuk memilihnya. */
  runningIds?: readonly string[];
  /** Pekerjaan yang sedang tampil di panel atas. */
  selectedId?: string | null;
  onSelect?: (entryId: string) => void;
  /** Rencana belum mulai yang dipilih (klik kartu) untuk tampil di panel Mulai pekerjaan. */
  pickedPlanId?: string | null;
  /** Memilih atau melepas pilihan kartu rencana yang belum mulai; kosong bila kartu tidak bisa dipilih. */
  onPickPlan?: (t: TodoItem) => void;
}) {
  const act = useRunner();
  const busyHintId = useId();
  const [actingId, setActingId] = useState<string | null>(null);
  const [actingKind, setActingKind] = useState<"start" | "cancel">("start");
  const [confirmId, setConfirmId] = useState<string | null>(null);
  // Tombol Batal yang harus kembali difokuskan setelah "Tidak" (tombolnya sempat diganti konfirmasi).
  const restoreFocus = useRef<string | null>(null);

  useEffect(() => {
    if (confirmId !== null || !restoreFocus.current) return;
    document.getElementById(restoreFocus.current)?.focus();
    restoreFocus.current = null;
  }, [confirmId]);

  const visible = todos.filter((t) => t.status !== "Batal" && t.date <= today);
  // Urutan kartu: yang belum mulai paling atas (rencana terbaru di atas sendiri), lalu yang berjalan, lalu yang selesai.
  const ordered = [
    ...visible.filter((t) => t.status === "Belum").reverse(),
    ...visible.filter((t) => t.status === "Berjalan"),
    ...visible.filter((t) => t.status === "Selesai"),
  ];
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

  // Rencana Berjalan yang pekerjaannya ada di daftar berjalan: kartunya bisa diklik.
  const pickable = (t: TodoItem): boolean =>
    (!!onSelect && t.status === "Berjalan" && !!t.entryId && runningIds.includes(t.entryId)) ||
    (!!onPickPlan && !busy && t.status === "Belum");
  const isSelected = (t: TodoItem): boolean =>
    t.status === "Belum" ? t.id === pickedPlanId : t.entryId === selectedId;

  const startPlan = (t: TodoItem) => {
    setConfirmId(null);
    setActingId(t.id);
    setActingKind("start");
    act.run(
      () => startAction({ activity: t.activity, description: t.description, todoId: t.id }),
      scrollToTimerOnPhone,
      { success: `Pekerjaan dimulai: ${t.activity}.`, refreshOnError: true, refresh: false },
    );
  };

  const cancelPlan = (t: TodoItem) => {
    setActingId(t.id);
    setActingKind("cancel");
    act.run(
      () => cancelTodoAction(t.id),
      () => setConfirmId(null),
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
    <>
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
          {ordered.map((t) => (
            <li
              key={t.id}
              className={[
                t.status === "Selesai" ? "done" : t.tertunda ? "tertunda" : "",
                pickable(t) ? "pick" : "",
                pickable(t) && isSelected(t) ? "sel" : "",
              ].filter(Boolean).join(" ")}
            >
              {pickable(t) ? (
                <button
                  type="button"
                  className="txt pick"
                  aria-pressed={isSelected(t)}
                  title={t.status === "Belum" ? "Tampilkan di panel Mulai pekerjaan" : "Tampilkan di panel Sedang dikerjakan"}
                  onClick={() => { if (t.status === "Belum") onPickPlan?.(t); else onSelect?.(t.entryId!); scrollToTimerOnPhone(); }}
                >
                  <b>{t.description}</b>
                  <span>
                    {t.activity}
                    {t.date !== today ? ` · rencana ${formatDateShort(t.date)}` : ""}
                  </span>
                </button>
              ) : (
                <div className="txt">
                  <b>{t.description}</b>
                  <span>
                    {t.activity}
                    {t.date !== today ? ` · rencana ${formatDateShort(t.date)}` : ""}
                  </span>
                </div>
              )}
              {t.tertunda && t.status !== "Selesai" && <span className="mark tertunda">Tertunda</span>}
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
    </>
  );
}

/** Dialog "Tambah rencana"; dibuka dari tombol di kartu Rencana & agenda kerja. */
export function AddTodoDialog({
  open,
  onClose,
  activities,
  today,
  busy = false,
}: {
  open: boolean;
  onClose: () => void;
  activities: readonly ActivityOption[];
  today: string;
  /** Sudah ada pekerjaan berjalan (akun satu tugas): Mulai ditahan sampai yang berjalan diakhiri. */
  busy?: boolean;
}) {
  const add = useRunner();
  const [activity, setActivity] = useState("");
  const [description, setDescription] = useState("");
  const [forDate, setForDate] = useState(today);
  // Judul yang diketik di menu Kegiatan dan tidak ada di daftar: masuk rencana di luar agenda lewat satu kegiatan penampung di kelompok 9.
  const [title, setTitle] = useState("");
  const adhoc = activities.filter((a) => a.group.startsWith("9"));
  const adhocActivity = (adhoc.find((a) => a.code === "X04") ?? adhoc[0])?.name ?? "";
  const custom = title !== "";

  const payload = custom
    ? {
        date: forDate,
        activity: adhocActivity,
        description: [title.trim(), description.trim()].filter(Boolean).join(" — "),
      }
    : { date: forDate, activity, description };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Tambah rencana"
      description={`Rencana muncul di daftar pada tanggalnya dan bisa dibuat sampai ${MAX_PLAN_DAYS_AHEAD} hari ke depan. Jam baru terhitung saat Anda menekan Mulai.`}
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={add.pending}>Tutup</button>
          <button
            className="btn go"
            disabled={add.pending}
            onClick={() =>
              add.run(
                () => addTodoAction(payload),
                () => { setActivity(""); setDescription(""); setTitle(""); onClose(); },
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
          <button
            className="btn go mulai"
            disabled={add.pending || busy || forDate !== today}
            title={busy ? "Akhiri dulu pekerjaan yang sedang berjalan" : forDate !== today ? "Mulai hanya untuk rencana hari ini" : undefined}
            onClick={() =>
              add.run(
                () => addAndStartTodoAction(payload),
                () => { setActivity(""); setDescription(""); setTitle(""); onClose(); scrollToTimerOnPhone(); },
                { success: "Rencana tersimpan dan pekerjaan dimulai.", refreshOnError: true, refresh: false },
              )
            }
          >
            {add.pending ? "Memulai…" : "Mulai"}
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
        <ActivitySelect
          value={activity}
          display={custom ? `Di luar agenda: ${title}` : undefined}
          onChange={(v) => { setActivity(v); setTitle(""); }}
          onAddCustom={(t) => { setActivity(""); setTitle(t); }}
          options={activities}
        />
      </Field>
      <Field label={custom ? "Uraian (opsional)" : "Apa yang akan dikerjakan"} error={custom ? undefined : add.errors.description}>
        <textarea value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      {add.errors.form && <p className="err" role="alert">{add.errors.form}</p>}
    </Dialog>
  );
}
