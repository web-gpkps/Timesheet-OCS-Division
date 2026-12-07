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
  /** Berasal dari pekerjaan yang diputuskan Tertunda: ditandai menonjol sampai selesai. */
  tertunda?: boolean;
}

/** Rencana yang masih menunggu atau berjalan (dipakai untuk hitungan di tab). */
export function waitingTodos(todos: readonly TodoItem[]): TodoItem[] {
  return todos.filter((t) => t.status === "Belum" || t.status === "Berjalan");
}

/** Today's plan. Each item can be started with one click, which opens a timed entry. */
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
  const [actingId, setActingId] = useState<string | null>(null);

  const visible = todos.filter((t) => t.status !== "Batal");
  const waiting = waitingTodos(visible);
  const doneCount = visible.filter((t) => t.status === "Selesai").length;

  return (
    <>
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
      description="Rencana tidak menghitung jam. Jam baru terhitung saat Anda menekan Mulai."
      footer={
        <>
          <button className="btn" onClick={onClose}>Tutup</button>
          <button
            className="btn go"
            disabled={add.pending}
            onClick={() =>
              add.run(
                () => addTodoAction(payload),
                () => { setDescription(""); setTitle(""); onClose(); },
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
