"use client";

import { useEffect, useId, useRef, useState } from "react";
import { addTodoAction, cancelTodoAction, startAction } from "@/app/actions";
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
}: {
  todos: readonly TodoItem[];
  today: string;
  /** A task is already running, so nothing else can be started. */
  busy: boolean;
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
  const waiting = waitingTodos(visible);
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
          {[...waiting, ...visible.filter((t) => t.status === "Selesai")].map((t) => (
            <li key={t.id} className={t.status === "Selesai" ? "done" : t.tertunda ? "tertunda" : ""}>
              <div className="txt">
                <b>{t.description}</b>
                <span>
                  {t.activity}
                  {t.date !== today ? ` · rencana ${formatDateShort(t.date)}` : ""}
                </span>
              </div>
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
}: {
  open: boolean;
  onClose: () => void;
  activities: readonly ActivityOption[];
  today: string;
}) {
  const add = useRunner();
  const [activity, setActivity] = useState("");
  const [description, setDescription] = useState("");
  const [forDate, setForDate] = useState(today);
  // Kegiatan di luar daftar: nama diketik sendiri, kategorinya dibatasi ke kelompok "9. Di luar rencana kerja".
  const [custom, setCustom] = useState(true);
  const [title, setTitle] = useState("");
  // Tanpa pilihan kategori: kegiatan buatan sendiri otomatis memakai satu kegiatan penampung di kelompok 9.
  const adhoc = activities.filter((a) => a.group.startsWith("9"));
  const adhocActivity = (adhoc.find((a) => a.code === "X04") ?? adhoc[0])?.name ?? "";

  function toggleCustom(on: boolean) {
    setCustom(on);
  }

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
      <div className="field">
        <label><span>Kegiatan</span></label>
        <div className="seg-pick" role="radiogroup" aria-label="Cara mengisi kegiatan" style={{ marginBottom: 10 }}>
          <label>
            <input type="radio" name="cara-kegiatan" checked={custom} onChange={() => toggleCustom(true)} />
            Tambah kegiatan (diketik)
          </label>
          <label>
            <input type="radio" name="cara-kegiatan" checked={!custom} onChange={() => toggleCustom(false)} />
            Pilih kegiatan
          </label>
        </div>
      </div>
      {custom ? (
        <Field label="Judul kegiatan" error={add.errors.description ?? add.errors.activity}>
          <input value={title} maxLength={200} placeholder="Contoh: Persiapan tamu audit BPK" onChange={(e) => setTitle(e.target.value)} />
        </Field>
      ) : (
        <Field label="Cari atau pilih dari daftar" error={add.errors.activity}>
          <ActivitySelect value={activity} onChange={setActivity} options={activities} />
        </Field>
      )}
      <Field label={custom ? "Uraian (opsional)" : "Apa yang akan dikerjakan"} error={custom ? undefined : add.errors.description}>
        <textarea value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      {add.errors.form && <p className="err" role="alert">{add.errors.form}</p>}
    </Dialog>
  );
}
