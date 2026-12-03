"use client";

import { useEffect, useRef, useState } from "react";
import {
  addEvidenceLinkAction,
  deleteEntryAction,
  manualEntryAction,
  updateEntryAction,
} from "@/app/actions";
import { DOCUMENT_ACCEPT, PHOTO_ACCEPT, type EvidenceKind } from "@/domain/evidence-file";
import { uploadEvidence } from "@/lib/evidence-upload-client";
import { formatClock, formatDateShort } from "@/lib/time";
import { ActivitySelect, type ActivityOption } from "./ActivitySelect";
import { Dialog, Field } from "./Dialog";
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

  useEffect(() => {
    if (!open) return;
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
    const payload = { date, name, activity, description, start, end, status, note, reason };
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
      <Field label="Kegiatan" error={errors.activity}>
        <ActivitySelect value={activity} onChange={setActivity} options={activities} />
      </Field>
      <Field
        label="Uraian pekerjaan / output"
        error={errors.description}
        hint={isLeave ? "Satu hari penuh cuti dicatat 6 jam, mis. 08:00–14:00." : undefined}
      >
        <textarea value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <div className="three">
        <Field label="Jam mulai" error={errors.start}>
          <input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label="Jam selesai" error={errors.end} hint={entry?.running ? "Kosongkan bila masih berjalan." : undefined}>
          <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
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
        hint={entry ? "Mengapa data ini diubah? Contoh: lupa menekan Selesai, jam sebenarnya 10:30." : "Mengapa tidak dicatat dengan tombol Mulai?"}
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
        File bukti di Google Drive tidak ikut terhapus.
      </p>
      <Field label="Alasan penghapusan (wajib)" error={errors.reason}>
        <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {errors.form && <p className="err" role="alert">{errors.form}</p>}
    </Dialog>
  );
}

type EvidenceTab = "link" | "photo" | "document";

export function EvidenceDialog({
  entry,
  onClose,
  onUploaded,
}: {
  entry: EntryRow | null;
  onClose: () => void;
  /** The saved link, shown at once: the page refresh may be served from a stale read. */
  onUploaded?: (entryId: string, url: string) => void;
}) {
  const link = useRunner();
  const [tab, setTab] = useState<EvidenceTab>("link");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [uploaded, setUploaded] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const refresh = useRunner();

  useEffect(() => {
    link.clear(); setUrl(""); setFile(null); setProgress(null); setUploadError(""); setUploaded(false); setTab("link");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry?.id]);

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
      onUploaded?.(entry.id, saved);
      setUploaded(true);
      setFile(null);
      if (input.current) input.current.value = "";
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
      title="Bukti pekerjaan"
      description={entry ? `${entry.activity}: ${entry.description}` : undefined}
      footer={<button className="btn" onClick={onClose}>Tutup</button>}
    >
      {entry && entry.links.length > 0 && (
        <ul style={{ margin: "0 0 14px", paddingLeft: 18 }}>
          {entry.links.map((l, i) => (
            <li key={l}><a href={l} target="_blank" rel="noopener noreferrer">Bukti {i + 1}</a></li>
          ))}
        </ul>
      )}
      {entry && entry.links.length === 0 && <p className="note" style={{ marginBottom: 12 }}>Belum ada bukti untuk pekerjaan ini.</p>}

      <div className="tabs" role="tablist" aria-label="Jenis bukti">
        {([["link", "Link"], ["photo", "Foto"], ["document", "Dokumen"]] as const).map(([key, label]) => (
          <button key={key} role="tab" aria-current={tab === key} onClick={() => { setTab(key); setFile(null); setUploadError(""); setUploaded(false); }}>
            {label}
          </button>
        ))}
      </div>

      {tab === "link" ? (
        <>
          <Field label="Alamat link (https://…)" error={link.errors.link ?? link.errors.form}>
            <input key="link" type="url" value={url} placeholder="https://drive.google.com/…" onChange={(e) => setUrl(e.target.value)} />
          </Field>
          <button
            className="btn go"
            disabled={link.pending || !url.trim()}
            onClick={() => entry && link.run(() => addEvidenceLinkAction(entry.id, url), () => setUrl(""))}
          >
            {link.pending ? "Menyimpan…" : "Tambahkan link"}
          </button>
        </>
      ) : (
        <>
          <Field
            label={tab === "photo" ? "Pilih foto (JPG, PNG, WEBP, HEIC)" : "Pilih dokumen (PDF, Word, Excel, PowerPoint)"}
            hint="Maksimal 100 MB. File disimpan di Google Drive tim OCS."
          >
            <input
              key={tab}
              ref={input}
              type="file"
              accept={tab === "photo" ? PHOTO_ACCEPT : DOCUMENT_ACCEPT}
              onChange={(e) => { setFile(e.target.files?.[0] ?? null); setUploaded(false); setUploadError(""); }}
            />
          </Field>
          {progress !== null && (
            <div style={{ marginBottom: 12 }}>
              <div className="bar" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
                <i style={{ width: `${progress}%` }} />
              </div>
              <p className="note">Mengunggah… {progress}%</p>
            </div>
          )}
          {uploadError && <p className="err" role="alert" style={{ marginBottom: 10 }}>{uploadError}</p>}
          {uploaded && <p className="banner ok" style={{ marginBottom: 10 }}>File terunggah dan link-nya tersimpan.</p>}
          <button className="btn go" disabled={!file || progress !== null} onClick={upload}>
            {progress !== null ? "Mengunggah…" : "Unggah ke Drive"}
          </button>
        </>
      )}
    </Dialog>
  );
}
