"use client";

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { addProgressAction, deleteProgressAction, editProgressAction } from "@/app/actions";
import {
  clockOf,
  dateOf,
  latestProgress,
  MAX_PROGRESS_TEXT,
  PROGRESS_STEP,
  type ProgressUpdate,
} from "@/domain/progress";
import { DOCUMENT_ACCEPT, PHOTO_ACCEPT, evidenceKindOf, validateEvidenceMetadata } from "@/domain/evidence-file";
import { remarkLines, type SessionRemark } from "@/domain/to-row";
import { uploadEvidence } from "@/lib/evidence-upload-client";
import { pastedFile } from "@/lib/paste-file";
import { formatDateShort } from "@/lib/time";
import { Dialog } from "./Dialog";
import { EvidenceDialog } from "./EntryDialogs";
import { FileDrop } from "./FileDrop";
import { useRunner } from "./use-runner";

/** Persen yang otomatis ditambahkan pada form update berikutnya (pengguna tetap bisa menggesernya). */
const AUTO_PCT_STEP = 10;

/** Garis skala 0–100%: geser kanan-kiri. Warna isi mengikuti posisi geser. */
function PctSlider({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <div className="pslider">
      <input
        type="range"
        min={0}
        max={100}
        step={PROGRESS_STEP}
        value={value}
        aria-label={label}
        style={{ "--p": `${value}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <output aria-live="off">{value}%</output>
    </div>
  );
}

function ProgressForm({
  initialText,
  initialPct,
  submitLabel,
  placeholder,
  run,
  pending,
  errors,
  onCancel,
  resetOnOk,
  withEvidence = false,
  compact = true,
  uploadPct = null,
}: {
  initialText: string;
  initialPct: number;
  submitLabel: string;
  placeholder: string;
  run: (text: string, pct: number, reset: () => void, file: File | null) => void;
  pending: boolean;
  errors: Record<string, string>;
  onCancel?: () => void;
  resetOnOk?: boolean;
  /** Tampilkan kotak upload evidence (opsional, file saja, tanpa link). */
  withEvidence?: boolean;
  /** Kotak evidence ringkas satu baris (panel Sedang dikerjakan); jendela dari tabel memakai ukuran biasa. */
  compact?: boolean;
  /** Kemajuan unggah evidence (0-100) selama file diunggah; null bila tidak sedang. */
  uploadPct?: number | null;
}) {
  const [text, setText] = useState(initialText);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const pickFile = (picked: File | null) => {
    setFileError("");
    if (picked && validateEvidenceMetadata(picked, "photo") && validateEvidenceMetadata(picked, "document")) {
      setFileError("File ini bukan foto atau dokumen yang didukung (JPG, PNG, WEBP, HEIC, PDF, Word, Excel, PowerPoint).");
      return;
    }
    setFile(picked);
  };
  const [pct, setPct] = useState(initialPct);
  // Setelah update tersimpan, persen awal berikutnya naik sendiri (nilai awal berubah).
  useEffect(() => { setPct(initialPct); }, [initialPct]);
  // Ctrl+V file (salinan dari File Explorer atau tangkapan layar) menjadi evidence; tempelan teks biasa tidak disentuh.
  // Di dalam jendela (Update Progress dari tabel) berlaku di mana pun pada jendela itu; di dashboard berlaku di panel Sedang dikerjakan atau halaman kosong.
  const root = useRef<HTMLDivElement>(null);
  const pickRef = useRef(pickFile);
  pickRef.current = pickFile;
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  useEffect(() => {
    if (!withEvidence) return;
    const onPaste = (e: ClipboardEvent) => {
      const el = root.current;
      if (!el || pendingRef.current) return;
      const dialog = el.closest("dialog");
      const target = e.target as Node | null;
      // Di dalam jendela: di mana pun pada jendela itu. Di dashboard: di mana pun pada halaman selama tidak ada jendela terbuka
      // (fokus bisa saja tertinggal di kartu rencana, chip, atau tombol lain; dulu hanya form/panel/body yang diterima sehingga
      // Ctrl+V kadang "macet" sampai kolom diklik). Form progress lain (mis. sedang mengubah update) tidak diganggu.
      const otherForm = (target as Element | null)?.closest?.(".pform");
      const inside = dialog
        ? dialog.contains(target) || target === document.body || target === document.documentElement
        : !document.querySelector("dialog[open]") && (!otherForm || otherForm === el);
      if (!inside) return;
      const pasted = pastedFile(e);
      if (!pasted) return;
      e.preventDefault();
      pickRef.current(pasted);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [withEvidence]);
  const submit = () => run(text, pct, () => { if (resetOnOk) { setText(""); setFile(null); } }, withEvidence ? file : null);
  return (
    <div className="pform" ref={root}>
      <input
        type="text"
        value={text}
        maxLength={MAX_PROGRESS_TEXT}
        placeholder={placeholder}
        aria-label="Isi update progress"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !pending) submit(); }}
      />
      <PctSlider value={pct} onChange={setPct} label="Persen progress" />
      {withEvidence && (
        <div className="pev-drop">
          <FileDrop
            label="Upload evidence (opsional)"
            compact={compact}
            accept={`${PHOTO_ACCEPT},${DOCUMENT_ACCEPT}`}
            file={file}
            onFile={pickFile}
            disabled={pending}
            photo={file ? evidenceKindOf(file) === "photo" : true}
          />
          {uploadPct !== null && (
            <div className="bar" role="progressbar" aria-label="Kemajuan unggah evidence" aria-valuenow={uploadPct} aria-valuemin={0} aria-valuemax={100}>
              <i style={{ width: `${uploadPct}%` }} />
            </div>
          )}
          {fileError && <p className="perr" role="alert">{fileError}</p>}
        </div>
      )}
      {(errors.text || errors.pct || errors.form) && (
        <p className="perr" role="alert">{errors.text ?? errors.pct ?? errors.form}</p>
      )}
      <div className="prow">
        <button className="btn small go" disabled={pending} onClick={submit}>
          {pending ? "Menyimpan…" : submitLabel}
        </button>
        {onCancel && <button className="btn small" disabled={pending} onClick={onCancel}>Batal</button>}
      </div>
    </div>
  );
}

function Item({
  entryId,
  entryDate,
  item,
  canChange,
  onEvidence,
  onView,
}: {
  entryId: string;
  entryDate: string;
  item: ProgressUpdate;
  canChange: boolean;
  onEvidence: () => void;
  /** Membuka keterangan lengkap satu update; kosong bila teksnya sudah tampil utuh. */
  onView?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const edit = useRunner();
  const del = useRunner();

  if (editing) {
    return (
      <li className="editing">
        <ProgressForm
          initialText={item.text}
          initialPct={item.pct}
          submitLabel="Simpan perubahan"
          placeholder="Isi update progress"
          pending={edit.pending}
          errors={edit.errors}
          onCancel={() => { edit.clear(); setEditing(false); }}
          run={(text, pct) => edit.run(() => editProgressAction(entryId, item.at, { text, pct }), () => setEditing(false))}
        />
      </li>
    );
  }
  return (
    <li>
      {/* Baris 1: waktu | batang pendek + persen | keterangan */}
      <div className="pline">
        <span className="when" title={item.at}>
          <b>{clockOf(item.at)}</b>
          {dateOf(item.at) !== entryDate && <small>{formatDateShort(dateOf(item.at))}</small>}
        </span>
        <span className="pbar" aria-hidden><i style={{ width: `${item.pct}%` }} /></span>
        <b className="ppct">{item.pct}%</b>
        <span className="ptext" title={item.text}>{item.text}</span>
      </div>
      {/* Baris 2: link evidence (satu per update) */}
      {item.links.length > 0 && (
        <div className="pev">
          {item.links.map((l, i) => (
            <a key={l} href={l} target="_blank" rel="noopener noreferrer">Evidence {i + 1}</a>
          ))}
        </div>
      )}
      {del.errors.form && <p className="perr" role="alert">{del.errors.form}</p>}
      {/* Baris 3: Upload Evidence | Ubah | Hapus | View All (tetap satu baris) */}
      {(canChange || onView) && (
        <div className="acts">
          {!canChange ? null : confirming ? (
            <>
              <button
                className="btn small danger"
                disabled={del.pending}
                onClick={() => del.run(() => deleteProgressAction(entryId, item.at), () => setConfirming(false))}
              >
                {del.pending ? "Menghapus…" : "Ya, hapus"}
              </button>
              <button className="btn small" disabled={del.pending} onClick={() => setConfirming(false)}>Batal</button>
            </>
          ) : (
            <>
              <button className="btn small" onClick={onEvidence}>
                {item.links.length > 0 ? (
                  "Ganti Evidence"
                ) : (
                  <>Upload Evidence <span className="opt">(Optional)</span></>
                )}
              </button>
              <button className="btn small" onClick={() => { edit.clear(); setEditing(true); }}>Ubah</button>
              <button className="btn small danger" onClick={() => setConfirming(true)}>Hapus</button>
            </>
          )}
          {onView && !confirming && (
            <button className="btn small view" onClick={onView} title="Lihat keterangan lengkap">View All</button>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Catatan perkembangan sebuah pekerjaan. Pegawai cukup menulis dan menyimpan; jam dan menitnya
 * dicatat server. Bisa diubah dan dihapus; setiap perubahan tercatat di Log Aktivitas.
 */
export function ProgressLog({
  entryId,
  entryDate,
  items,
  previous,
  canAdd,
  canChange,
  full = false,
  title,
}: {
  entryId: string;
  entryDate: string;
  items: readonly ProgressUpdate[];
  /** Catatan dan alasan koreksi sesi-sesi sebelumnya (pekerjaan yang dilanjutkan); tampil di daftar bersama update progress. */
  previous?: readonly SessionRemark[];
  /** Hanya selama pekerjaan masih berjalan. */
  canAdd: boolean;
  canChange: boolean;
  /** Tampilan lengkap: keterangan tidak dipotong dan tidak ada tombol View All. Dipakai di jendela dari tabel. */
  full?: boolean;
  /** Judul pekerjaan untuk jendela View All. */
  title?: string;
}) {
  const add = useRunner();
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [evidenceAt, setEvidenceAt] = useState<string | null>(null);
  const [viewAt, setViewAt] = useState<string | null>(null);
  const evidenceItem = items.find((u) => u.at === evidenceAt) ?? null;
  const viewItem = items.find((u) => u.at === viewAt) ?? null;
  const last = latestProgress(items);
  const notes = remarkLines(previous);
  // Satu daftar menurut waktu (terbaru di atas): update progress semua sesi dan tulisan sesi sebelumnya.
  const timeline = [
    ...items.map((u) => ({ at: u.at, progress: u, note: null as (typeof notes)[number] | null })),
    ...notes.map((n) => ({ at: n.at, progress: null as ProgressUpdate | null, note: n })),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));

  return (
    <div className={full ? "prog full" : "prog"}>
      <div className="prog-head">
        <h3>Update progress</h3>
        <span className="note">
          {last ? `${items.length} update, terakhir ${last.pct}%` : notes.length > 0 ? `${notes.length} catatan sesi sebelumnya` : "Belum ada update"}
        </span>
      </div>

      {canAdd && (
        <ProgressForm
          initialText=""
          initialPct={Math.min(100, (last?.pct ?? 0) + AUTO_PCT_STEP)}
          submitLabel="Simpan progress"
          placeholder="Contoh: sudah cek 8 dari 14 laporan"
          pending={add.pending || uploadPct !== null}
          errors={uploadError ? { ...add.errors, form: uploadError } : add.errors}
          resetOnOk
          withEvidence
          compact={!full}
          uploadPct={uploadPct}
          run={async (text, pct, reset, file) => {
            // Evidence opsional diunggah dulu; bila gagal, update belum disimpan dan bisa dicoba lagi atau tanpa file.
            setUploadError("");
            let link: string | undefined;
            if (file && text.trim()) {
              try {
                setUploadPct(0);
                link = (await uploadEvidence({ endpoint: `/api/evidence/${encodeURIComponent(entryId)}`, file, kind: evidenceKindOf(file), onProgress: setUploadPct })).url;
              } catch (error) {
                setUploadError(error instanceof Error ? error.message : "Evidence gagal diupload.");
                return;
              } finally {
                setUploadPct(null);
              }
            }
            add.run(() => addProgressAction(entryId, { text, pct, link }), reset);
          }}
        />
      )}

      {timeline.length > 0 && (
        <ol className="plist">
          {timeline.map(({ progress: u, note: n }) =>
            u ? (
              <Item key={u.at} entryId={u.owner ?? entryId} entryDate={entryDate} item={u}
                canChange={canChange}
                onEvidence={() => setEvidenceAt(u.at)}
                onView={full ? undefined : () => setViewAt(u.at)}
              />
            ) : n ? (
              <li key={n.key} className="pnote">
                <div className="pline">
                  <span className="when" title={n.at}>
                    <b>{clockOf(n.at)}</b>
                    {dateOf(n.at) !== entryDate && <small>{formatDateShort(dateOf(n.at))}</small>}
                  </span>
                  <span className="plabel">{n.label}</span>
                  <span className="ptext" title={n.text}>{n.text}</span>
                </div>
              </li>
            ) : null,
          )}
        </ol>
      )}
      {!canAdd && timeline.length === 0 && <p className="note">Tidak ada update progress untuk pekerjaan ini.</p>}

      {/* Di luar panel hijau supaya gaya panel jam tidak ikut mewarnai jendela ini. */}
      {viewItem &&
        createPortal(
          <Dialog
            open
            onClose={() => setViewAt(null)}
            title="Update progress"
            description={title}
            footer={<button className="btn" onClick={() => setViewAt(null)}>Tutup</button>}
          >
            <div className="pdetail">
              <div className="pdhead">
                <b>{clockOf(viewItem.at)}</b>
                <small>{formatDateShort(dateOf(viewItem.at))}</small>
                <span className="pbar" aria-hidden><i style={{ width: `${viewItem.pct}%` }} /></span>
                <b className="ppct">{viewItem.pct}%</b>
              </div>
              <p>{viewItem.text}</p>
              {viewItem.links.length > 0 && (
                <p className="pev">
                  {viewItem.links.map((l, i) => (
                    <a key={l} href={l} target="_blank" rel="noopener noreferrer">Evidence {i + 1}</a>
                  ))}
                </p>
              )}
            </div>
          </Dialog>,
          document.body,
        )}
      {evidenceItem &&
        createPortal(
          <EvidenceDialog
            entry={{ id: evidenceItem.owner ?? entryId, activity: "", description: "", links: [] }}
            update={evidenceItem}
            onClose={() => setEvidenceAt(null)}
          />,
          document.body,
        )}
    </div>
  );
}

/** Jendela untuk melihat (dan mengelola) update progress dari tabel pekerjaan. */
export function ProgressDialog({
  entry,
  canChange,
  today,
  onClose,
}: {
  entry: { id: string; date: string; activity: string; description: string; running: boolean; progress: readonly ProgressUpdate[]; previousRemarks?: readonly SessionRemark[] } | null;
  canChange: boolean;
  today: string;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={entry !== null}
      onClose={onClose}
      title="Update Progress"
      description={entry ? `${entry.activity}: ${entry.description}` : undefined}
      footer={<button className="btn" onClick={onClose}>Tutup</button>}
    >
      {entry && (
        <ProgressLog
          entryId={entry.id}
          entryDate={entry.date}
          items={entry.progress}
          previous={entry.previousRemarks}
          canAdd={canChange && entry.running && entry.date === today}
          canChange={canChange}
          full
        />
      )}
    </Dialog>
  );
}

/**
 * Kolom Remarks ringkas secara default: progress terakhir dan cuplikan catatan.
 * View / Hide membuka semua progress dan tulisan lengkap. Evidence ada di tombol Upload Evidence.
 */
export function Remarks({
  entryDate,
  items,
  note,
  extra,
  previousRemarks = [],
  done = false,
}: {
  entryDate: string;
  items: readonly ProgressUpdate[];
  note: string;
  /** Tulisan pegawai lain pada baris ini, mis. "Dikoreksi: alasan" atau "Diisi manual: alasan". */
  extra?: { label: string; text: string; title?: string } | null;
  previousRemarks?: readonly SessionRemark[];
  done?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();
  const last = latestProgress(items);
  if (!last && !note && !extra && previousRemarks.length === 0) return <span className="sub">Belum ada</span>;
  const visiblePrevious = expanded ? previousRemarks : !note && !extra ? previousRemarks.slice(-1) : [];
  // Pekerjaan yang sudah Selesai otomatis 100%, walau update terakhirnya lebih rendah.
  const pct = last ? (done ? 100 : last.pct) : null;
  return (
    <div className={`remarks-box${expanded ? "" : " compact"}`}>
      {pct !== null && (
        <div className="pmini">
          <span className="pbar" aria-hidden><i style={{ width: `${pct}%` }} /></span>
          <b>{pct}%</b>
        </div>
      )}
      <div id={contentId} className="rem-content">
        {last && (
          <ol className="rem-list">
            {(expanded ? items : [last]).map((u) => (
              <li key={u.at} title={u.at}>
                <span className="rem-when">
                  {clockOf(u.at)}
                  {dateOf(u.at) !== entryDate && <small>{formatDateShort(dateOf(u.at))}</small>}
                </span>
                <b className="rem-pct">{u.pct}%</b>
                <span className="rem-text">{u.text}</span>
              </li>
            ))}
          </ol>
        )}
        {note && <div className="rem-line"><b>Catatan:</b> {note}</div>}
        {extra && <div className="rem-line" title={extra.title}><b>{extra.label}:</b> {extra.text}</div>}
        {visiblePrevious.map((session) => (
          <div key={session.id} className="rem-content">
            <span className="rem-when">Sesi sebelumnya · {formatDateShort(session.date)}</span>
            {session.note && <div className="rem-line"><b>Catatan:</b> {session.note}</div>}
            {(session.source === "koreksi" || session.source === "manual") && session.correctionReason && (
              <div className="rem-line" title={session.updatedAt}>
                <b>{session.source === "koreksi" ? "Dikoreksi" : "Diisi manual"}:</b> {session.correctionReason}
              </div>
            )}
          </div>
        ))}
      </div>
      <button
        type="button"
        className="rem-toggle no-print"
        aria-expanded={expanded}
        aria-controls={contentId}
        aria-label={`${expanded ? "Hide" : "View"} remarks${items.length > 0 ? `, ${items.length} update progress` : ""}`}
        onClick={() => setExpanded((value) => !value)}
      >
        {expanded ? "Hide" : "View"}{!expanded && items.length > 1 && ` (${items.length})`}
      </button>
    </div>
  );
}
