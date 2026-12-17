"use client";

import { useEffect, useRef, useState } from "react";
import {
  addEvidenceLinkAction,
  continueEntryAction,
  addProgressLinkAction,
  attachProgressEvidenceAction,
  deleteEntryAction,
  editEntryTextAction,
  manualEntryAction,
  updateEntryAction,
} from "@/app/actions";
import type { ProgressUpdate } from "@/domain/progress";
import type { SessionRemark } from "@/domain/to-row";
import { DOCUMENT_ACCEPT, PHOTO_ACCEPT, validateEvidenceMetadata, type EvidenceKind } from "@/domain/evidence-file";
import { uploadEvidence } from "@/lib/evidence-upload-client";
import { pastedFile } from "@/lib/paste-file";
import { scrollToTimerOnPhone } from "@/lib/scroll-timer";
import { formatClock, formatDateShort } from "@/lib/time";
import { ActivitySelect, type ActivityOption } from "./ActivitySelect";
import { Dialog, Field } from "./Dialog";
import { FileDrop } from "./FileDrop";
import { TimeField } from "./TimeField";
import { useRunner } from "./use-runner";

export interface EntryRow {
  id: string;
  date: string;
  name: string;
  activity: string;
  description: string;
  startSecs: number | null;
  endSecs: number | null;
  hours: number | null;
  status: "Selesai" | "Proses" | "Tertunda";
  links: string[];
  note: string;
  group: string;
  kind: "Rencana kerja" | "Di luar rencana" | "Tidak bekerja";
  running: boolean;
  source: "timer" | "manual" | "koreksi" | "sheet";
  correctionReason: string;
  updatedAt: string;
  progress: readonly ProgressUpdate[];
  previousRemarks?: readonly SessionRemark[];
  /** Pekerjaan ini melanjutkan sesi sebelumnya: rincian jam tiap sesi (terlama dulu), sesi lama tidak tampil sebagai baris sendiri. */
  sessions?: readonly string[];
}

/** "08:30–09:00", or "08:30–berjalan" while the entry is still open. */
export function entryTimeRange(e: Pick<EntryRow, "startSecs" | "endSecs" | "running">): string {
  const from = e.startSecs !== null ? formatClock(e.startSecs) : "—";
  const to = e.endSecs !== null ? formatClock(e.endSecs) : e.running ? "berjalan" : "—";
  return `${from}–${to}`;
}

/** What the sheet can tell us about a stored link. Drive links carry no file type, so most are just "Link". */
export type EvidenceLabelKind = "Link" | "Foto" | "Dokumen";

const kindFromUrl = (url: string): EvidenceLabelKind => {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return "Link"; }
  if (parsed.hostname === "docs.google.com" && /^\/(document|spreadsheets|presentation)\//.test(parsed.pathname)) return "Dokumen";
  if (/\.(jpe?g|png|webp|heic)$/i.test(parsed.pathname)) return "Foto";
  if (/\.(pdf|docx?|xlsx?|pptx?)$/i.test(parsed.pathname)) return "Dokumen";
  return "Link";
};

/** "Link 1", "Foto 1", "Link 2": numbered per kind. `known` holds the kind of links this browser just added. */
export function evidenceLabels(links: readonly string[], known: Readonly<Record<string, EvidenceLabelKind>> = {}): string[] {
  const seen: Record<string, number> = {};
  return links.map((url) => {
    const kind = known[url] ?? kindFromUrl(url);
    seen[kind] = (seen[kind] ?? 0) + 1;
    return `${kind} ${seen[kind]}`;
  });
}

/** Create an entry after the fact, or correct an existing one. Either way a reason is required (optional for the accounts in `canSkipReason`). */
export function EntryEditor({
  open,
  onClose,
  entry,
  activities,
  today,
  peopleChoices,
  defaultName,
  canContinue = false,
  reasonOptional = false,
}: {
  open: boolean;
  onClose: () => void;
  entry: EntryRow | null;
  activities: readonly ActivityOption[];
  today: string;
  /** Managers may record work for someone else. Empty for everybody else. */
  peopleChoices: readonly string[];
  defaultName: string;
  /** Pekerjaan Selesai atau Tertunda milik sendiri bisa dilanjutkan dengan timer baru. */
  canContinue?: boolean;
  /** Akun tertentu (Agatha, Melisa) boleh mengosongkan alasan. Server memeriksa lagi; ini hanya label. */
  reasonOptional?: boolean;
}) {
  const { pending, errors, run, clear } = useRunner();
  const cont = useRunner();
  const [date, setDate] = useState(today);
  const [name, setName] = useState(defaultName);
  const [activity, setActivity] = useState("");
  const [description, setDescription] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [status, setStatus] = useState<EntryRow["status"]>("Selesai");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  // Hanya saat mengisi baru: judul yang diketik di menu Kegiatan dan tidak ada di daftar (dicatat di kegiatan penampung kelompok 9).
  const [title, setTitle] = useState("");
  const adhoc = activities.filter((a) => a.group.startsWith("9"));
  const adhocActivity = (adhoc.find((a) => a.code === "X04") ?? adhoc[0])?.name ?? "";
  const typed = !entry && title !== "";
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setTitle("");
    clear();
    cont.clear();
    setDate(entry?.date ?? today);
    setName(entry?.name ?? defaultName);
    setActivity(entry?.activity ?? "");
    setDescription(entry?.description ?? "");
    setStart(entry?.startSecs != null ? formatClock(entry.startSecs) : "");
    setEnd(entry?.endSecs != null ? formatClock(entry.endSecs) : "");
    setStatus(entry?.status ?? "Selesai");
    setNote(entry?.note ?? "");
    setReason("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entry?.id]);

  // Setelah simpan gagal, kolom bergalat pertama (sering "Alasan" di dasar dialog, di luar layar ponsel)
  // digulir ke tampilan. Fokus hanya di layar non-sentuh: di ponsel fokus membuka papan ketik yang menutupi galatnya.
  useEffect(() => {
    if (Object.keys(errors).length === 0) return;
    const target = body.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-form-error]');
    target?.scrollIntoView({ block: "center" });
    if (target?.matches("input, select, textarea") && !window.matchMedia("(pointer: coarse)").matches) {
      target.focus({ preventScroll: true });
    }
  }, [errors]);

  const isLeave = activities.find((a) => a.name === activity)?.group.startsWith("0") ?? false;

  const submit = () => {
    const payload = {
      date,
      name,
      activity: typed ? adhocActivity : activity,
      description: typed ? [title.trim(), description.trim()].filter(Boolean).join(" — ") : description,
      start,
      end,
      status,
      note,
      reason,
    };
    run(
      () => (entry ? updateEntryAction(entry.id, payload) : manualEntryAction(payload)),
      onClose,
      {
        success: entry ? "Koreksi disimpan dan dicatat di log." : "Pekerjaan terlewat disimpan dan ditandai isian manual.",
        refreshOnError: true,
        refresh: false,
      },
    );
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide
      title={entry ? "Koreksi pekerjaan" : "Isi pekerjaan yang terlewat"}
      description={
        entry
          ? "Perubahan dicatat bersama alasan dan waktunya di Log Aktivitas."
          : "Untuk pekerjaan yang lupa dicatat dengan tombol Mulai. Entri ini ditandai sebagai isian manual."
      }
      footer={
        <>
          {entry && canContinue && (
            <button
              className="btn go mulai"
              style={{ marginRight: "auto" }}
              disabled={pending || cont.pending}
              title="Buka timer baru untuk melanjutkan pekerjaan ini"
              onClick={() =>
                cont.run(
                  () => continueEntryAction(entry.id),
                  () => { onClose(); scrollToTimerOnPhone(); },
                  { success: "Pekerjaan dilanjutkan, timer berjalan." },
                )
              }
            >
              {cont.pending ? "Membuka timer…" : entry.status === "Tertunda" ? "Teruskan" : "Lanjutkan task"}
            </button>
          )}
          <button className="btn" onClick={onClose} disabled={pending}>Batal</button>
          <button className="btn go" onClick={submit} disabled={pending}>
            {pending ? "Menyimpan…" : entry ? "Simpan koreksi" : "Simpan pekerjaan"}
          </button>
        </>
      }
    >
      <div ref={body}>
        <div className="two">
          <Field label="Tanggal" error={errors.date}>
            <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
          </Field>
          {!entry && peopleChoices.length > 0 ? (
            <Field label="Nama" error={errors.name}>
              <select value={name} onChange={(e) => setName(e.target.value)}>
                {peopleChoices.map((p) => <option key={p}>{p}</option>)}
              </select>
            </Field>
          ) : (
            <Field label="Nama">
              <input value={entry?.name ?? defaultName} readOnly />
            </Field>
          )}
        </div>
        <Field label="Kegiatan" error={errors.activity}>
          <ActivitySelect
            value={activity}
            display={typed ? `Di luar agenda: ${title}` : undefined}
            onChange={(v) => { setActivity(v); setTitle(""); }}
            onAddCustom={entry ? undefined : (t) => { setActivity(""); setTitle(t); }}
            options={activities}
          />
        </Field>
        <Field
          label={typed ? "Uraian pekerjaan / output (opsional)" : "Uraian pekerjaan / output"}
          error={typed ? undefined : errors.description}
          hint={isLeave ? "Satu hari penuh cuti dicatat 6 jam, mis. 08:00–14:00." : undefined}
        >
          <textarea value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <div className="three">
          <Field label="Jam mulai" error={errors.start}>
            <TimeField value={start} onChange={setStart} />
          </Field>
          <Field label="Jam selesai" error={errors.end} hint={entry?.running ? "Kosongkan bila masih berjalan." : undefined}>
            <TimeField value={end} onChange={setEnd} />
          </Field>
          <Field label="Status" error={errors.status}>
            <select value={status} onChange={(e) => setStatus(e.target.value as EntryRow["status"])}>
              <option>Selesai</option>
              <option>Proses</option>
              <option>Tertunda</option>
            </select>
          </Field>
        </div>
        <Field label={status === "Tertunda" ? "Kendala (opsional)" : "Catatan (opsional)"} error={errors.note}>
          <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Field
          label={reasonOptional ? "Alasan (opsional)" : "Alasan (wajib)"}
          error={errors.reason}
          hint={entry ? "Mengapa data ini diubah? Contoh: lupa menekan Akhiri pekerjaan, jam sebenarnya 10:30." : "Mengapa tidak dicatat dengan tombol Mulai?"}
        >
          <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {errors.form && <p className="err" role="alert" data-form-error>{errors.form}</p>}
        {entry && canContinue && (
          <p className="note" style={{ marginTop: 10 }}>
            {entry.status === "Tertunda" ? "Teruskan" : "Lanjutkan task"} membuka timer baru untuk pekerjaan ini (kegiatan dan uraian sama). Isian koreksi di atas tidak ikut disimpan.
          </p>
        )}
        {cont.errors.form && <p className="err" role="alert">{cont.errors.form}</p>}
      </div>
    </Dialog>
  );
}

/**
 * Edit ringan judul (kegiatan) dan keterangan (uraian) satu pekerjaan. Jam, status, dan bukti tidak berubah; tidak perlu alasan.
 * Menu Kegiatan sama dengan Mulai pekerjaan: ketikan yang tidak ada di daftar masuk sebagai "di luar agenda".
 */
export function EditTextDialog({
  entry,
  activities,
  onClose,
}: {
  entry: Pick<EntryRow, "id" | "activity" | "description"> | null;
  activities: readonly ActivityOption[];
  onClose: () => void;
}) {
  const { pending, errors, run, clear } = useRunner();
  const [activity, setActivity] = useState("");
  const [description, setDescription] = useState("");
  const [title, setTitle] = useState("");
  const adhoc = activities.filter((a) => a.group.startsWith("9"));
  const adhocActivity = (adhoc.find((a) => a.code === "X04") ?? adhoc[0])?.name ?? "";
  const custom = title !== "";

  useEffect(() => {
    if (!entry) return;
    clear();
    setActivity(entry.activity);
    setDescription(entry.description);
    setTitle("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry?.id]);

  const payload = custom
    ? { activity: adhocActivity, description: [title.trim(), description.trim()].filter(Boolean).join(" — ") }
    : { activity, description };

  return (
    <Dialog
      open={entry !== null}
      onClose={onClose}
      title="Edit pekerjaan"
      description="Mengubah judul (kegiatan) dan keterangan saja. Jam, status, dan bukti tidak berubah. Perubahan tercatat di Log Aktivitas."
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={pending}>Batal</button>
          <button
            className="btn go"
            disabled={pending}
            onClick={() =>
              entry &&
              run(() => editEntryTextAction(entry.id, payload), onClose, { success: "Perubahan disimpan.", refreshOnError: true, refresh: false })
            }
          >
            {pending ? "Menyimpan…" : "Simpan"}
          </button>
        </>
      }
    >
      <Field label="Judul (kegiatan)" error={errors.activity}>
        <ActivitySelect
          value={activity}
          display={custom ? `Di luar agenda: ${title}` : undefined}
          onChange={(v) => { setActivity(v); setTitle(""); }}
          onAddCustom={(t) => { setActivity(""); setTitle(t); }}
          options={activities}
        />
      </Field>
      <Field label="Keterangan" error={errors.description}>
        <textarea value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      {errors.form && <p className="err" role="alert">{errors.form}</p>}
    </Dialog>
  );
}

export function DeleteEntryDialog({
  entry,
  onClose,
}: {
  entry: EntryRow | null;
  onClose: () => void;
}) {
  const { pending, errors, run, clear } = useRunner();
  const [reason, setReason] = useState("");
  useEffect(() => { clear(); setReason(""); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [entry?.id]);

  return (
    <Dialog
      open={entry !== null}
      onClose={onClose}
      title="Hapus pekerjaan"
      description={entry ? `${entry.activity} · ${formatDateShort(entry.date)} · ${entryTimeRange(entry)}` : undefined}
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={pending}>Jangan hapus</button>
          <button
            className="btn danger"
            disabled={pending}
            onClick={() =>
              entry &&
              run(() => deleteEntryAction(entry.id, reason), onClose, {
                success: "Pekerjaan dihapus dan dicatat di log.",
                refreshOnError: true,
                refresh: false,
              })
            }
          >
            {pending ? "Menghapus…" : "Hapus pekerjaan"}
          </button>
        </>
      }
    >
      <p style={{ marginBottom: 12 }}>
        Pekerjaan ini dihapus dari daftar. Admin tetap bisa melihat isinya di log bersama alasan di bawah.
        File bukti di Database tidak ikut terhapus.
      </p>
      <Field label="Alasan penghapusan (wajib)" error={errors.reason}>
        <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {errors.form && <p className="err" role="alert">{errors.form}</p>}
    </Dialog>
  );
}

type EvidenceTab = "link" | "photo" | "document";
const TAB_LABEL: Record<EvidenceTab, EvidenceLabelKind> = { link: "Link", photo: "Foto", document: "Dokumen" };

/**
 * Bukti pekerjaan. Bila `update` diisi, dialog ini bekerja untuk satu update progress: link atau
 * file yang masuk tetap tersimpan di Bukti pekerjaan, lalu ditautkan ke update itu.
 */
export function EvidenceDialog({
  entry,
  update,
  onClose,
  onUploaded,
  kinds,
  readOnly = false,
}: {
  entry: Pick<EntryRow, "id" | "activity" | "description" | "links"> | null;
  update?: { at: string; text: string; links: readonly string[] } | null;
  onClose: () => void;
  /** The saved link, shown at once: the page refresh may be served from a stale read. */
  onUploaded?: (entryId: string, url: string, kind: EvidenceLabelKind) => void;
  /** Kind of the links added from this browser, for labels the stored URL cannot give. */
  kinds?: Readonly<Record<string, EvidenceLabelKind>>;
  /** Hanya melihat evidence yang terlampir (pegawai lain di tampilan tim); tanpa form upload. */
  readOnly?: boolean;
}) {
  const link = useRunner();
  const [tab, setTab] = useState<EvidenceTab>("photo");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [uploaded, setUploaded] = useState(false);
  const [linkSaved, setLinkSaved] = useState(false);
  // Hasil unggah ditampilkan besar (centang / silang) lalu dialog menutup sendiri.
  const [outcome, setOutcome] = useState<{ ok: boolean; message: string } | null>(null);
  const refresh = useRunner();

  useEffect(() => {
    link.clear(); setUrl(""); setFile(null); setProgress(null); setUploadError(""); setUploaded(false); setLinkSaved(false); setTab("photo"); setOutcome(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry?.id, update?.at]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!outcome) return;
    const timer = setTimeout(() => onCloseRef.current(), outcome.ok ? 1800 : 3200);
    return () => clearTimeout(timer);
  }, [outcome]);

  const shown = update ? update.links : entry?.links ?? [];

  // File masuk dari tempelan Ctrl+V (salinan dari File Explorer atau tangkapan layar), seret-lepas, atau jendela pilih file.
  // Jenis tab menyesuaikan isi (foto atau dokumen); file yang tidak didukung ditolak dengan pesan.
  const takeFile = (picked: File | null) => {
    setUploaded(false);
    setUploadError("");
    if (!picked) {
      setFile(null);
      return;
    }
    const asPhoto = validateEvidenceMetadata(picked, "photo");
    const asDocument = validateEvidenceMetadata(picked, "document");
    if (asPhoto && asDocument) {
      setUploadError(
        asPhoto === asDocument
          ? asPhoto
          : "File ini bukan foto atau dokumen yang didukung (JPG, PNG, WEBP, HEIC, PDF, Word, Excel, PowerPoint).",
      );
      return;
    }
    setTab(asPhoto ? "document" : "photo");
    setFile(picked);
  };
  const takeFileRef = useRef(takeFile);
  takeFileRef.current = takeFile;

  // Ctrl+V di mana pun pada dialog. Tempelan teks biasa, mis. link, tidak disentuh.
  useEffect(() => {
    if (!entry) return;
    const onPaste = (e: ClipboardEvent) => {
      const pasted = pastedFile(e);
      if (!pasted) return;
      e.preventDefault();
      takeFileRef.current(pasted);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [entry?.id, update?.at]);

  const upload = async () => {
    if (!entry || !file || (tab !== "photo" && tab !== "document")) return;
    setUploadError("");
    setProgress(0);
    try {
      const { url: saved } = await uploadEvidence({
        endpoint: `/api/evidence/${encodeURIComponent(entry.id)}`,
        file,
        kind: tab as EvidenceKind,
        onProgress: setProgress,
      });
      if (update) {
        const attached = await attachProgressEvidenceAction(entry.id, update.at, saved);
        if (!attached.ok) throw new Error(Object.values(attached.errors)[0] ?? "Gagal menautkan evidence ke update progress.");
      }
      onUploaded?.(entry.id, saved, TAB_LABEL[tab]);
      setUploaded(true);
      setFile(null);
      setOutcome({ ok: true, message: "Evidence terupload" });
      // Reload the list from the sheet. Toast too: the dialog stays open, so the banner alone is not announced.
      refresh.run(async () => ({ ok: true }), undefined, { success: "File terunggah dan link-nya tersimpan." });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Upload gagal.";
      setUploadError(message);
      setOutcome({ ok: false, message });
    } finally {
      setProgress(null);
    }
  };

  const switchTab = (next: EvidenceTab) => {
    setTab(next);
    setFile(null);
    setUploadError("");
    setUploaded(false);
    setLinkSaved(false);
  };

  return (
    <Dialog
      open={entry !== null}
      onClose={onClose}
      title={update ? "Upload evidence progress" : readOnly ? "Evidence terlampir" : "Upload evidence"}
      description={entry ? (update ? `Update progress: ${update.text}` : `${entry.activity}: ${entry.description}`) : undefined}
      footer={<button className="btn" onClick={onClose}>Tutup</button>}
    >
      {outcome && (
        <div className={`upload-result ${outcome.ok ? "ok" : "fail"}`} role={outcome.ok ? "status" : "alert"}>
          <span className="upload-result-ico" aria-hidden>{outcome.ok ? "✓" : "✕"}</span>
          <b>{outcome.ok ? "Evidence terupload" : "Evidence gagal diupload"}</b>
          {!outcome.ok && <p>{outcome.message}</p>}
        </div>
      )}
      {!outcome && entry && shown.length > 0 && (
        <ul style={{ margin: "0 0 14px", paddingLeft: 18 }}>
          {evidenceLabels(shown, kinds).map((label, i) => (
            <li key={shown[i]}><a href={shown[i]} target="_blank" rel="noopener noreferrer">{update ? `Evidence ${i + 1}` : label}</a></li>
          ))}
        </ul>
      )}
      {!outcome && entry && !update && (
        <p className="ev-count">
          {shown.length > 0 ? <><b>{shown.length}</b> evidence terlampir</> : "Belum ada evidence terlampir."}
        </p>
      )}
      {!outcome && !readOnly && (
        <>
      {entry && update && shown.length > 0 && !uploaded && (
        <p className="banner warn" role="note" style={{ marginBottom: 14 }}>
          Update ini sudah punya evidence. Satu update hanya menyimpan satu evidence, jadi evidence yang Anda kirim sekarang
          akan <b>menggantikan</b> yang sudah ada.
        </p>
      )}
      {entry && update && shown.length === 0 && (
        <p className="note" style={{ marginBottom: 12 }}>Belum ada evidence untuk update ini. Evidence bersifat opsional.</p>
      )}

      {/* Tombol pilihan biasa (aria-pressed), bukan role=tab: tanpa janji panah/panel yang tidak ada. */}
      <div className="tabs" role="group" aria-label="Jenis bukti">
        {(["photo", "document", "link"] as const).map((key) => (
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => switchTab(key)}>
            {TAB_LABEL[key]}
          </button>
        ))}
      </div>

      {tab === "link" ? (
        <>
          <Field label="Alamat link (https://…)" error={link.errors.link ?? link.errors.form}>
            <input key="link-input" type="url" value={url} placeholder="https://…" onChange={(e) => { setUrl(e.target.value); setLinkSaved(false); }} />
          </Field>
          {linkSaved && <p className="banner ok" style={{ marginBottom: 10 }}>Link tersimpan dan ditambahkan ke daftar bukti.</p>}
          <button
            className="btn go"
            disabled={link.pending || !url.trim()}
            onClick={() =>
              entry &&
              link.run(
                () => (update ? addProgressLinkAction(entry.id, update.at, url) : addEvidenceLinkAction(entry.id, url)),
                () => { setUrl(""); setLinkSaved(true); },
                { success: "Link bukti tersimpan.", refreshOnError: true, refresh: false },
              )
            }
          >
            {link.pending ? "Menyimpan…" : "Tambahkan link"}
          </button>
        </>
      ) : (
        <>
          <FileDrop
            label={tab === "photo" ? "Foto (JPG, PNG, WEBP, HEIC)" : "Dokumen (PDF, Word, Excel, PowerPoint)"}
            accept={tab === "photo" ? PHOTO_ACCEPT : DOCUMENT_ACCEPT}
            file={file}
            onFile={takeFile}
            disabled={progress !== null}
            photo={tab === "photo"}
          />
          <p className="note" style={{ marginTop: -6, marginBottom: 12 }}>Maksimal 100 MB. File disimpan di Database tim OCS.</p>
          {progress !== null && (
            <div style={{ marginBottom: 12 }}>
              <div className="bar" role="progressbar" aria-label="Kemajuan unggah" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
                <i style={{ width: `${progress}%` }} />
              </div>
              <p className="note">Uploading… {progress}%</p>
            </div>
          )}
          {uploadError && <p className="err" role="alert" style={{ marginBottom: 10 }}>{uploadError}</p>}
          {uploaded && <p className="banner ok" style={{ marginBottom: 10 }}>File terunggah dan link-nya tersimpan.</p>}
          <button className="btn go" disabled={!file || progress !== null} onClick={upload}>
            {progress !== null ? "Uploading…" : "Upload"}
          </button>
        </>
      )}
        </>
      )}
    </Dialog>
  );
}
