"use client";

import { useEffect, useRef, useState } from "react";
import {
  addEvidenceLinkAction,
  addProgressLinkAction,
  attachProgressEvidenceAction,
  deleteEntryAction,
  manualEntryAction,
  updateEntryAction,
} from "@/app/actions";
import type { ProgressUpdate } from "@/domain/progress";
import { DOCUMENT_ACCEPT, PHOTO_ACCEPT, validateEvidenceMetadata, type EvidenceKind } from "@/domain/evidence-file";
import { uploadEvidence } from "@/lib/evidence-upload-client";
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
}

/** Create an entry after the fact, or correct an existing one. Either way a reason is required. */
export function EntryEditor({
  open,
  onClose,
  entry,
  activities,
  today,
  peopleChoices,
  defaultName,
}: {
  open: boolean;
  onClose: () => void;
  entry: EntryRow | null;
  activities: readonly ActivityOption[];
  today: string;
  /** Managers may record work for someone else. Empty for everybody else. */
  peopleChoices: readonly string[];
  defaultName: string;
}) {
  const { pending, errors, run, clear } = useRunner();
  const [date, setDate] = useState(today);
  const [name, setName] = useState(defaultName);
  const [activity, setActivity] = useState("");
  const [description, setDescription] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [status, setStatus] = useState<EntryRow["status"]>("Selesai");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  // Hanya saat mengisi baru: kegiatan boleh diketik sendiri (dicatat di kegiatan penampung kelompok 9).
  const [custom, setCustom] = useState(true);
  const [title, setTitle] = useState("");
  const adhoc = activities.filter((a) => a.group.startsWith("9"));
  const adhocActivity = (adhoc.find((a) => a.code === "X04") ?? adhoc[0])?.name ?? "";
  const typed = !entry && custom;

  useEffect(() => {
    if (!open) return;
    setCustom(true);
    setTitle("");
    clear();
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
          <button className="btn" onClick={onClose} disabled={pending}>Batal</button>
          <button className="btn go" onClick={submit} disabled={pending}>
            {pending ? "Menyimpan…" : entry ? "Simpan koreksi" : "Simpan pekerjaan"}
          </button>
        </>
      }
    >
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
      {!entry && (
        <div className="field">
          <label><span>Kegiatan</span></label>
          <div className="seg-pick" role="radiogroup" aria-label="Cara mengisi kegiatan" style={{ marginBottom: 10 }}>
            <label>
              <input type="radio" name="cara-kegiatan-manual" checked={custom} onChange={() => setCustom(true)} />
              Tambah kegiatan (diketik)
            </label>
            <label>
              <input type="radio" name="cara-kegiatan-manual" checked={!custom} onChange={() => setCustom(false)} />
              Pilih kegiatan
            </label>
          </div>
        </div>
      )}
      {typed ? (
        <Field label="Judul kegiatan" error={errors.description ?? errors.activity}>
          <input value={title} maxLength={200} placeholder="Contoh: Persiapan tamu audit BPK" onChange={(e) => setTitle(e.target.value)} />
        </Field>
      ) : (
        <Field label={entry ? "Kegiatan" : "Cari atau pilih dari daftar"} error={errors.activity}>
          <ActivitySelect value={activity} onChange={setActivity} options={activities} />
        </Field>
      )}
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
      <Field label="Catatan / kendala (opsional)" error={errors.note}>
        <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Field
        label="Alasan (wajib)"
        error={errors.reason}
        hint={entry ? "Mengapa data ini diubah? Contoh: lupa menekan Akhiri pekerjaan, jam sebenarnya 10:30." : "Mengapa tidak dicatat dengan tombol Mulai?"}
      >
        <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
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
      description={entry ? `${entry.activity} · ${formatDateShort(entry.date)}` : undefined}
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={pending}>Jangan hapus</button>
          <button
            className="btn danger"
            disabled={pending}
            onClick={() => entry && run(() => deleteEntryAction(entry.id, reason), onClose)}
          >
            {pending ? "Menghapus…" : "Hapus pekerjaan"}
          </button>
        </>
      }
    >
      <p style={{ marginBottom: 12 }}>
        Baris ini dikosongkan dari Input Harian. Isinya tetap tersimpan di Log Aktivitas beserta alasan di bawah.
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

/**
 * Bukti pekerjaan. Bila `update` diisi, dialog ini bekerja untuk satu update progress: link atau
 * file yang masuk tetap tersimpan di Bukti pekerjaan, lalu ditautkan ke update itu.
 */
export function EvidenceDialog({
  entry,
  update,
  onClose,
}: {
  entry: Pick<EntryRow, "id" | "activity" | "description" | "links"> | null;
  update?: { at: string; text: string; links: readonly string[] } | null;
  onClose: () => void;
}) {
  const link = useRunner();
  const [tab, setTab] = useState<EvidenceTab>("photo");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [uploaded, setUploaded] = useState(false);
  const refresh = useRunner();

  useEffect(() => {
    link.clear(); setUrl(""); setFile(null); setProgress(null); setUploadError(""); setUploaded(false); setTab("photo");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry?.id, update?.at]);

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
      const pasted = e.clipboardData?.files?.[0];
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
      const { url } = await uploadEvidence({
        endpoint: `/api/evidence/${encodeURIComponent(entry.id)}`,
        file,
        kind: tab as EvidenceKind,
        onProgress: setProgress,
      });
      if (update) {
        const attached = await attachProgressEvidenceAction(entry.id, update.at, url);
        if (!attached.ok) throw new Error(Object.values(attached.errors)[0] ?? "Gagal menautkan evidence ke update progress.");
      }
      setUploaded(true);
      setFile(null);
      refresh.run(async () => ({ ok: true })); // reload the list from the sheet
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Upload gagal.");
    } finally {
      setProgress(null);
    }
  };

  return (
    <Dialog
      open={entry !== null}
      onClose={onClose}
      title={update ? "Upload evidence progress" : "Bukti pekerjaan"}
      description={entry ? (update ? `Update progress: ${update.text}` : `${entry.activity}: ${entry.description}`) : undefined}
      footer={<button className="btn" onClick={onClose}>Tutup</button>}
    >
      {entry && shown.length > 0 && (
        <ul style={{ margin: "0 0 14px", paddingLeft: 18 }}>
          {shown.map((l, i) => (
            <li key={l}><a href={l} target="_blank" rel="noopener noreferrer">{update ? `Evidence ${i + 1}` : `Bukti ${i + 1}`}</a></li>
          ))}
        </ul>
      )}
      {entry && update && shown.length > 0 && !uploaded && (
        <p className="banner warn" role="note" style={{ marginBottom: 14 }}>
          Update ini sudah punya evidence. Satu update hanya menyimpan satu evidence, jadi evidence yang Anda kirim sekarang
          akan <b>menggantikan</b> yang sudah ada.
        </p>
      )}
      {entry && shown.length === 0 && (
        <p className="note" style={{ marginBottom: 12 }}>
          {update ? "Belum ada evidence untuk update ini. Evidence bersifat opsional." : "Belum ada bukti untuk pekerjaan ini."}
        </p>
      )}

      <div className="tabs" role="tablist" aria-label="Jenis bukti">
        {([["photo", "Foto"], ["document", "Dokumen"], ["link", "Link"]] as const).map(([key, label]) => (
          <button key={key} role="tab" aria-current={tab === key} onClick={() => { setTab(key); setFile(null); setUploadError(""); setUploaded(false); }}>
            {label}
          </button>
        ))}
      </div>

      {tab === "link" ? (
        <>
          <Field label="Alamat link (https://…)" error={link.errors.link ?? link.errors.form}>
            <input key="link-input" type="url" value={url} placeholder="https://…" onChange={(e) => setUrl(e.target.value)} />
          </Field>
          <button
            className="btn go"
            disabled={link.pending || !url.trim()}
            onClick={() =>
              entry && link.run(
                () => (update ? addProgressLinkAction(entry.id, update.at, url) : addEvidenceLinkAction(entry.id, url)),
                () => setUrl(""),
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
              <div className="bar" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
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
    </Dialog>
  );
}
