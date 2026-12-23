"use client";

import { useEffect, useRef, useState } from "react";
import { SelectionLink } from "./SelectionLink";
import { continueAcrossMidnightAction, finishAction, startAction } from "@/app/actions";
import { workHours } from "@/domain/break-time";
import { DOCUMENT_ACCEPT, PHOTO_ACCEPT, evidenceKindOf, validateEvidenceMetadata, type EvidenceKind } from "@/domain/evidence-file";
import { uploadEvidence } from "@/lib/evidence-upload-client";
import { pastedFile } from "@/lib/paste-file";
import { formatClock, formatDateShort, formatElapsed, formatHours, jakartaNow } from "@/lib/time";
import { ActivitySelect, type ActivityOption } from "./ActivitySelect";
import { BreakNotice } from "./BreakNotice";
import type { ProgressUpdate } from "@/domain/progress";
import { Dialog, Field } from "./Dialog";
import { ElapsedClock, WallClock, elapsedMs, useServerClock } from "./Elapsed";
import { EditTextDialog } from "./EntryDialogs";
import { FileDrop } from "./FileDrop";
import type { SessionRemark } from "@/domain/to-row";
import { ProgressLog } from "./ProgressLog";
import { AddTodoDialog, TodoList, waitingTodos, type TodoItem } from "./TodoPanel";
import { useRunner } from "./use-runner";

export interface RunningInfo {
  id: string;
  activity: string;
  description: string;
  date: string;
  startSecs: number;
  startedAt: number | null;
  progress: readonly ProgressUpdate[];
  previousRemarks?: readonly SessionRemark[];
}

/**
 * The clock. Pressing Mulai makes the server stamp the start time, and pressing Selesai
 * stamps the end, so the measured time is the real time — nobody types it in.
 */
export function TimerPanel({
  pauseNoteOptional,
  running,
  runnings,
  onSelect,
  activities,
  serverEpoch,
  today,
  onCorrect,
  todos,
  finishRequest,
}: {
  pauseNoteOptional: boolean;
  /** Pekerjaan yang sedang ditampilkan di panel ini (yang dipilih bila ada beberapa). */
  running: RunningInfo | null;
  /** Semua pekerjaan berjalan milik sendiri. */
  runnings: readonly RunningInfo[];
  /** Pilih pekerjaan mana yang tampil di panel ini. */
  onSelect: (id: string) => void;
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
  const serverNow = useServerClock(serverEpoch);
  const start = useRunner();
  const finish = useRunner();
  const roll = useRunner();
  const tabsRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  // Pilihan pekerjaan digulir ke kanan-kiri; yang terpilih selalu dibawa ke tampilan.
  const shownId = running?.id;
  useEffect(() => {
    const bar = tabsRef.current;
    const on = bar?.querySelector<HTMLElement>("button.on");
    if (!bar || !on) return;
    bar.scrollTo({ left: on.offsetLeft - bar.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2, behavior: "smooth" });
  }, [shownId]);
  const [activity, setActivity] = useState("");
  const [description, setDescription] = useState("");
  // Rencana yang dipilih dari menu Kegiatan; ikut terkirim agar rencana itu ditandai Berjalan.
  const [todoId, setTodoId] = useState<string | undefined>(undefined);
  // Judul rencana di luar agenda yang diketik langsung di menu Kegiatan (tidak ada di daftar).
  const [customTitle, setCustomTitle] = useState("");
  // Rencana belum mulai yang dipilih dari kartu: panel kiri berganti menjadi Mulai pekerjaan untuk rencana itu.
  const [pickedPlanId, setPickedPlanId] = useState<string | null>(null);
  const pickedPlan = todos.find((t) => t.id === pickedPlanId && t.status === "Belum") ?? null;
  // Memilih pekerjaan berjalan lain (chip, kartu, tabel) melepas pilihan rencana.
  useEffect(() => { setPickedPlanId(null); }, [shownId]);
  const adhoc = activities.filter((a) => a.group.startsWith("9"));
  const adhocActivity = (adhoc.find((a) => a.code === "X04") ?? adhoc[0])?.name ?? "";
  const [finishing, setFinishing] = useState(false);
  const [status, setStatus] = useState<"Selesai" | "Tertunda">("Selesai");
  const [note, setNote] = useState("");
  const [finalText, setFinalText] = useState("");
  // Evidence opsional saat mengakhiri: file (foto/dokumen). Diunggah sebelum jam dihentikan,
  // jadi bila gagal pekerjaan tetap berjalan dan bisa dicoba lagi atau dikosongkan.
  const [evFile, setEvFile] = useState<File | null>(null);
  const [evProgress, setEvProgress] = useState<number | null>(null);
  const [evError, setEvError] = useState("");
  const resetEvidence = () => { setEvFile(null); setEvProgress(null); setEvError(""); };
  const pickEvidence = (picked: File | null) => {
    setEvError("");
    if (!picked) { setEvFile(null); return; }
    if (validateEvidenceMetadata(picked, "photo") && validateEvidenceMetadata(picked, "document")) {
      setEvError("File ini bukan foto atau dokumen yang didukung (JPG, PNG, WEBP, HEIC, PDF, Word, Excel, PowerPoint).");
      return;
    }
    setEvFile(picked);
  };
  // Ctrl+V file di mana pun pada dialog Akhiri menjadi evidence; tempelan teks biasa tidak disentuh.
  const pickEvidenceRef = useRef(pickEvidence);
  pickEvidenceRef.current = pickEvidence;
  useEffect(() => {
    if (!finishing) return;
    const onPaste = (e: ClipboardEvent) => {
      const pasted = pastedFile(e);
      if (!pasted) return;
      e.preventDefault();
      pickEvidenceRef.current(pasted);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [finishing]);
  const [addOpen, setAddOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  // Lama berjalan saat dialog dibuka; jam yang berdetak tidak ikut ke dalam dialog.
  const [elapsedAtOpen, setElapsedAtOpen] = useState(0);

  useEffect(() => {
    if (!finishRequest || !running || running.date !== today) return;
    finish.clear();
    resetEvidence();
    setFinalText(running.description);
    setElapsedAtOpen(elapsedMs(running, serverNow()));
    setStatus("Selesai");
    setFinishing(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finishRequest]);

  const openFinish = (hasil: "Selesai" | "Tertunda") => {
    if (!running) return;
    finish.clear();
    resetEvidence();
    setFinalText(running.description);
    setElapsedAtOpen(elapsedMs(running, serverNow()));
    setStatus(hasil);
    setFinishing(true);
  };

  const submitStart = () =>
    start.run(
      () => startAction({ activity, description, todoId, asPlan: !todoId }),
      () => { setDescription(""); setTodoId(undefined); setCustomTitle(""); },
      {
        success: `Pekerjaan dimulai: ${activity}.`,
        refreshOnError: true,
        refresh: false,
      },
    );

  const wide = running !== null || waitingTodos(todos).length > 0;

  const planHead = (
    <div className="plan-head">
      <h3>Rencana Kerja Diluar Agenda</h3>
      <button className="btn small" onClick={() => setAddOpen(true)}>
        Tambah rencana
      </button>
    </div>
  );
  const planList = (
    <TodoList
      todos={todos}
      today={today}
      runningIds={runnings.map((r) => r.id)}
      selectedId={pickedPlan ? null : (running?.id ?? null)}
      onSelect={onSelect}
      pickedPlanId={pickedPlan?.id ?? null}
      onPickPlan={wide ? (t) => setPickedPlanId((cur) => (cur === t.id ? null : t.id)) : undefined}
    />
  );
  const plan = (
    <div className="plan">
      {planHead}
      <div className="plan-list">{planList}</div>
    </div>
  );
  const addDialog = <AddTodoDialog open={addOpen} onClose={() => setAddOpen(false)} activities={activities} today={today} />;

  const startDeck = (parallel: boolean, withPlan = true) => (
    <section className={parallel ? "deck start-more" : "deck"} aria-label={parallel ? "Mulai pekerjaan lain" : "Mulai pekerjaan"}>
      <h2>
        {parallel ? "Mulai pekerjaan lain" : "Mulai pekerjaan"}
        {!parallel && <BreakNotice serverEpoch={serverEpoch} />}
      </h2>
      {!parallel && <WallClock serverEpoch={serverEpoch} />}
      <p className="sub" style={{ marginBottom: 16 }}>
        {parallel ? "Berjalan bersamaan dengan pekerjaan yang sedang dikerjakan. Jam mulai dicatat otomatis." : "Jam mulai dicatat otomatis saat Anda menekan tombol."}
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
      {withPlan && plan}
    </section>
  );

  // Saat timer berjalan, pekerjaan baru bisa dimulai dari kartu rencana.
  const planDeck = (
    <section className="deck plan-only" aria-label="Rencana kerja">
      {planHead}
      <div className="plan plan-scroll">{planList}</div>
    </section>
  );

  const pickDeck = pickedPlan && (
    <section className="deck start-pick" aria-label="Mulai pekerjaan dari rencana">
      <h2>Mulai pekerjaan</h2>
      {!running && <WallClock serverEpoch={serverEpoch} />}
      <p className="what" style={{ marginTop: 14 }}>{pickedPlan.activity}</p>
      <p className="sub">{pickedPlan.description}</p>
      {start.errors.form && <p className="err" role="alert" style={{ marginTop: 10 }}>{start.errors.form}</p>}
      <div className="live-acts start-pick-acts" style={{ marginTop: 18 }}>
        <button className="btn big" disabled={start.pending} onClick={() => setPickedPlanId(null)}>
          {running ? "Kembali ke pekerjaan berjalan" : "Batal pilih"}
        </button>
        <button
          className="btn go big"
          disabled={start.pending}
          onClick={() =>
            start.run(
              () => startAction({ activity: pickedPlan.activity, description: pickedPlan.description, todoId: pickedPlan.id }),
              () => setPickedPlanId(null),
              { success: `Pekerjaan dimulai: ${pickedPlan.activity}.`, refreshOnError: true, refresh: false },
            )
          }
        >
          {start.pending ? "Memulai…" : "Mulai"}
        </button>
      </div>
    </section>
  );

  if (running) {
    const stale = running.date !== today;

    const liveDeck = (
      <section className="deck live" aria-label="Pekerjaan berjalan" key={running.id}>
        <h2>
          <span className="pulse" aria-hidden />
          Sedang dikerjakan
          {runnings.length > 1 && <span className="run-count">{runnings.length} berjalan</span>}
          <BreakNotice serverEpoch={serverEpoch} />
        </h2>
        {runnings.length > 1 && (
          <div ref={tabsRef} className="run-tabs no-print no-present" role="group" aria-label="Pilih pekerjaan berjalan">
            {runnings.map((r) => (
              <button
                key={r.id}
                type="button"
                className={r.id === running.id ? "on" : ""}
                aria-pressed={r.id === running.id}
                title={`${r.activity}: ${r.description}`}
                onClick={() => onSelect(r.id)}
              >
                {r.description}
              </button>
            ))}
          </div>
        )}
        <ElapsedClock serverEpoch={serverEpoch} running={running} stale={false} />
        <p className="what">{running.activity}</p>
        <p className="sub">
          {running.description} · mulai {formatClock(running.startSecs)}
          <button type="button" className="edit-mini on-dark no-print no-present" aria-label="Edit judul dan keterangan pekerjaan yang berjalan" onClick={() => setEditOpen(true)}>
            Edit
          </button>
        </p>

        {!stale && (
          <ProgressLog entryId={running.id} entryDate={running.date} items={running.progress} previous={running.previousRemarks} canAdd canChange title={`${running.activity}: ${running.description}`} />
        )}

        {stale ? (
          <div className="midnight-ask" style={{ marginTop: 16 }} role="group" aria-label="Pekerjaan melewati tengah malam">
            <p style={{ marginBottom: 10 }}>
              <b>Pekerjaan ini melewati jam 12 malam.</b> Dimulai {formatDateShort(running.date)} pukul {formatClock(running.startSecs)} dan belum diakhiri.
              Apakah masih dikerjakan sampai sekarang, atau lupa diakhiri?
            </p>
            {roll.errors.form && <p className="err" role="alert" style={{ marginBottom: 10 }}>{roll.errors.form}</p>}
            <div className="live-acts">
              <button
                className="btn go big"
                disabled={roll.pending}
                onClick={() => roll.run(() => continueAcrossMidnightAction(running.id), undefined, { success: "Pekerjaan dilanjutkan di hari ini, timer terus berjalan.", refreshOnError: true, refresh: false })}
              >
                {roll.pending ? "Menyambung…" : "Masih dikerjakan, lanjutkan"}
              </button>
              <button className="btn stop big" disabled={roll.pending} onClick={() => onCorrect(running.id)}>
                Lupa diakhiri, isi jam selesai
              </button>
            </div>
          </div>
        ) : (
          <div className="live-acts" style={{ marginTop: 18 }}>
            <button className="btn stop big" onClick={() => openFinish("Selesai")}>
              Akhiri pekerjaan
            </button>
            {/* Tunda: dialog yang sama dengan hasil "Tertunda" terpilih (kendala wajib diisi); pekerjaan lanjut esok lewat Tertunda. */}
            <button className="btn tunda big" onClick={() => openFinish("Tertunda")}>
              Tunda
            </button>
          </div>
        )}
      </section>
    );

    return (
      <>
        <div className="deck-board" ref={boardRef}>
          {pickDeck || liveDeck}
          {planDeck}
          <SelectionLink boardRef={boardRef} watch={`${running.id}|${pickedPlan?.id ?? ""}`} />
        </div>
        {addDialog}
        <EditTextDialog entry={editOpen ? running : null} activities={activities} onClose={() => setEditOpen(false)} />

        <Dialog
          open={finishing}
          onClose={() => setFinishing(false)}
          title={status === "Tertunda" ? "Tunda pekerjaan" : "Akhiri pekerjaan"}
          description={`${running.activity}, berjalan ${formatElapsed(elapsedAtOpen)}`}
          footer={
            <>
              <button className="btn" onClick={() => setFinishing(false)} disabled={finish.pending || evProgress !== null}>
                Kembali bekerja
              </button>
              <button
                className="btn go"
                disabled={finish.pending || evProgress !== null}
                onClick={async () => {
                  // Evidence dulu (opsional): gagal di sini berarti jam belum dihentikan dan dialog tetap terbuka.
                  setEvError("");
                  try {
                    if (evFile) {
                      const kind: EvidenceKind = evidenceKindOf(evFile);
                      setEvProgress(0);
                      await uploadEvidence({ endpoint: `/api/evidence/${encodeURIComponent(running.id)}`, file: evFile, kind, onProgress: setEvProgress });
                      setEvFile(null);
                    }
                  } catch (error) {
                    setEvError(error instanceof Error ? error.message : "Evidence gagal diupload.");
                    setEvProgress(null);
                    return;
                  }
                  setEvProgress(null);
                  // Perkiraan di klien; jam selesai yang sah dicatat server.
                  const took = formatHours(workHours(running.date, running.startSecs, jakartaNow(serverNow()).secs));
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
                {evProgress !== null ? "Mengunggah evidence…" : finish.pending ? "Menyimpan…" : "Simpan dan hentikan jam"}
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
            label={status === "Tertunda" ? (pauseNoteOptional ? "Kendala (opsional)" : "Kendala (wajib)") : "Catatan (opsional)"}
            error={finish.errors.note}
          >
            <textarea value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div className="finish-evidence">
            <FileDrop
              label="Upload evidence (opsional): foto atau dokumen"
              compact
              accept={`${PHOTO_ACCEPT},${DOCUMENT_ACCEPT}`}
              file={evFile}
              onFile={pickEvidence}
              disabled={evProgress !== null || finish.pending}
              photo={evFile ? validateEvidenceMetadata(evFile, "photo") === null : true}
            />
            {evProgress !== null && (
              <div style={{ marginBottom: 12 }}>
                <div className="bar" role="progressbar" aria-label="Kemajuan unggah evidence" aria-valuenow={evProgress} aria-valuemin={0} aria-valuemax={100}>
                  <i style={{ width: `${evProgress}%` }} />
                </div>
                <p className="note">Mengunggah evidence… {evProgress}%</p>
              </div>
            )}
            {evError && <p className="err" role="alert">{evError}</p>}
          </div>
          {finish.errors.status && <p className="err">{finish.errors.status}</p>}
          {finish.errors.form && <p className="err" role="alert">{finish.errors.form}</p>}
          <p className="note" style={{ marginBottom: 12 }}>
            Jam selesai dicatat otomatis saat Anda menyimpan. Evidence bersifat opsional dan
            bisa juga ditambahkan nanti dari daftar pekerjaan.
          </p>
        </Dialog>
      </>
    );
  }

  // Bila ada rencana, tampilkan Mulai pekerjaan di kiri dan daftar rencana di kanan.
  if (wide) {
    return (
      <>
        <div className="deck-board" ref={boardRef}>
          {pickDeck || startDeck(false, false)}
          {planDeck}
          <SelectionLink boardRef={boardRef} watch={pickedPlan?.id ?? ""} />
        </div>
        {addDialog}
      </>
    );
  }

  return (
    <>
      {startDeck(false)}
      {addDialog}
    </>
  );
}
