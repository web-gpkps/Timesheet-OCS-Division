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
  const body = useRef<HTMLDivElement>(null);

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
    const payload = { date, name, activity, description, start, end, status, note, reason };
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
        <Field label={status === "Tertunda" ? "Kendala (wajib)" : "Catatan (opsional; wajib bila Tertunda)"} error={errors.note}>
          <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Field
          label="Alasan (wajib)"
          error={errors.reason}
          hint={entry ? "Mengapa data ini diubah? Contoh: lupa menekan Selesai, jam sebenarnya 10:30." : "Mengapa tidak dicatat dengan tombol Mulai?"}
        >
          <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {errors.form && <p className="err" role="alert" data-form-error>{errors.form}</p>}
      </div>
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
        File bukti di Drive tidak ikut terhapus.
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

export function EvidenceDialog({
  entry,
  onClose,
  onUploaded,
  kinds,
}: {
  entry: EntryRow | null;
  onClose: () => void;
  /** The saved link, shown at once: the page refresh may be served from a stale read. */
  onUploaded?: (entryId: string, url: string, kind: EvidenceLabelKind) => void;
  /** Kind of the links added from this browser, for labels the stored URL cannot give. */
  kinds?: Readonly<Record<string, EvidenceLabelKind>>;
}) {
  const link = useRunner();
  const [tab, setTab] = useState<EvidenceTab>("link");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [uploaded, setUploaded] = useState(false);
  const [linkSaved, setLinkSaved] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const refresh = useRunner();

  useEffect(() => {
    link.clear(); setUrl(""); setFile(null); setProgress(null); setUploadError(""); setUploaded(false); setLinkSaved(false); setTab("link");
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
      onUploaded?.(entry.id, saved, TAB_LABEL[tab]);
      setUploaded(true);
      setFile(null);
      if (input.current) input.current.value = "";
      // Reload the list from the sheet. Toast too: the dialog stays open, so the banner alone is not announced.
      refresh.run(async () => ({ ok: true }), undefined, { success: "File terunggah dan link-nya tersimpan." });
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Upload gagal.");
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
      title="Bukti pekerjaan"
      description={entry ? `${entry.activity}: ${entry.description}` : undefined}
      footer={<button className="btn" onClick={onClose}>Tutup</button>}
    >
      {entry && entry.links.length > 0 && (
        <ul style={{ margin: "0 0 14px", paddingLeft: 18 }}>
          {evidenceLabels(entry.links, kinds).map((label, i) => (
            <li key={entry.links[i]}><a href={entry.links[i]} target="_blank" rel="noopener noreferrer">{label}</a></li>
          ))}
        </ul>
      )}
      {entry && entry.links.length === 0 && <p className="note" style={{ marginBottom: 12 }}>Belum ada bukti untuk pekerjaan ini.</p>}

      {/* Tombol pilihan biasa (aria-pressed), bukan role=tab: tanpa janji panah/panel yang tidak ada. */}
      <div className="tabs" role="group" aria-label="Jenis bukti">
        {(Object.keys(TAB_LABEL) as EvidenceTab[]).map((key) => (
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => switchTab(key)}>
            {TAB_LABEL[key]}
          </button>
        ))}
      </div>

      {tab === "link" ? (
        <>
          <Field label="Alamat link (https://…)" error={link.errors.link ?? link.errors.form}>
            <input key="link" type="url" value={url} placeholder="https://drive.google.com/…" onChange={(e) => { setUrl(e.target.value); setLinkSaved(false); }} />
          </Field>
          {linkSaved && <p className="banner ok" style={{ marginBottom: 10 }}>Link tersimpan dan ditambahkan ke daftar bukti.</p>}
          <button
            className="btn go"
            disabled={link.pending || !url.trim()}
            onClick={() =>
              entry &&
              link.run(
                () => addEvidenceLinkAction(entry.id, url),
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
              <div className="bar" role="progressbar" aria-label="Kemajuan unggah" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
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
