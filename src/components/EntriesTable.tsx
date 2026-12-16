"use client";

import { useEffect, useState } from "react";
import { formatDateShort, formatHours } from "@/lib/time";
import type { ActivityOption } from "./ActivitySelect";
import { continueEntryAction } from "@/app/actions";
import { Dialog } from "./Dialog";
import { ProgressDialog, ProgressMini } from "./ProgressLog";
import { scrollToTimerOnPhone } from "@/lib/scroll-timer";
import { useRunner } from "./use-runner";
import {
  DeleteEntryDialog,
  EditTextDialog,
  EntryEditor,
  EvidenceDialog,
  entryTimeRange,
  evidenceLabels,
  type EntryRow,
  type EvidenceLabelKind,
} from "./EntryDialogs";

/** Entries as a table, with correct / evidence / delete for the rows the viewer may change. */
export function EntriesTable({
  entries,
  activities,
  today,
  viewerName,
  canEditAll,
  editableNames,
  showPerson,
  showDate,
  emptyTitle,
  emptyHint,
  requestEdit,
  allowCreate = true,
  createRequest = 0,
  dimDone = false,
  onFinish,
  selectedId = null,
  onSelectRunning,
  allowContinue = false,
}: {
  entries: readonly EntryRow[];
  activities: readonly ActivityOption[];
  today: string;
  viewerName: string;
  canEditAll: boolean;
  /** For managers: everyone they can record work for. */
  editableNames: readonly string[];
  showPerson: boolean;
  showDate: boolean;
  emptyTitle: string;
  emptyHint: string;
  /** Lets a sibling (the timer panel) open the correction dialog for an entry. */
  requestEdit?: { id: string; nonce: number } | null;
  allowCreate?: boolean;
  /** Tombol "Isi pekerjaan terlewat" ada di luar tabel (kepala panel): tiap kenaikan angka ini membuka dialognya. */
  createRequest?: number;
  /** Baris Selesai ditampilkan abu-abu (tidak terlalu pudar); tombol aksinya tetap jelas. */
  dimDone?: boolean;
  /** Akhiri pekerjaan yang sedang berjalan (hanya milik sendiri, hari ini). */
  onFinish?: (id: string) => void;
  /** Pekerjaan berjalan yang sedang tampil di panel atas (akun multi task). */
  selectedId?: string | null;
  /** Klik baris pekerjaan berjalan milik sendiri memilihnya untuk tampil di panel atas. */
  onSelectRunning?: (id: string) => void;
  /** Tampilkan tombol Teruskan pada pekerjaan Tertunda milik sendiri (membuka timer baru untuk pekerjaan yang sama). */
  allowContinue?: boolean;
}) {
  const cont = useRunner();
  const [continuingId, setContinuingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [textId, setTextId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [evidenceId, setEvidenceId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [progressId, setProgressId] = useState<string | null>(null);
  const [linksId, setLinksId] = useState<string | null>(null);
  // Links this browser just uploaded, until the server's data includes them.
  const [uploadedLinks, setUploadedLinks] = useState<Record<string, string[]>>({});
  const [uploadedKinds, setUploadedKinds] = useState<Record<string, EvidenceLabelKind>>({});

  useEffect(() => {
    if (requestEdit) setEditingId(requestEdit.id);
  }, [requestEdit]);
  useEffect(() => {
    if (createRequest > 0) setCreating(true);
  }, [createRequest]);

  const rows = entries.map((e) => {
    const extra = (uploadedLinks[e.id] ?? []).filter((l) => !e.links.includes(l));
    return extra.length === 0 ? e : { ...e, links: [...e.links, ...extra] };
  });
  const byId = (id: string | null) => rows.find((e) => e.id === id) ?? null;
  const canChange = (e: EntryRow) => canEditAll || e.name === viewerName;
  // Baris pekerjaan berjalan milik sendiri bisa diklik untuk memilih tampilannya di panel atas.
  const pickRow = (e: EntryRow) => !!onSelectRunning && e.running && e.name === viewerName;
  const tableName = showDate ? "Tabel riwayat pekerjaan" : "Tabel pekerjaan hari ini";
  // Nama aksesibel tombol/tautan: label yang terlihat di depan, lalu pekerjaan mana (sama untuk semua baris Riwayat).
  const rowContext = (e: EntryRow) =>
    [e.activity, showDate ? formatDateShort(e.date) : "", entryTimeRange(e), showPerson ? e.name : ""].filter(Boolean).join(", ");

  return (
    <>
      {allowCreate && (
        <div className="no-print no-present" style={{ display: "flex", justifyContent: "flex-end", padding: "0 18px 10px" }}>
          <button className="btn small soft-red" onClick={() => setCreating(true)}>Isi pekerjaan terlewat</button>
        </div>
      )}
      {rows.length === 0 ? (
        <div className="empty">
          <b>{emptyTitle}</b>
          {emptyHint}
        </div>
      ) : (
        <div className="scroll" role="region" aria-label={tableName} tabIndex={0}>
          <table className="t cards">
            <caption className="sr-only">{tableName}</caption>
            <thead>
              <tr>
                {showDate && <th>Tanggal</th>}
                {showPerson && <th>Nama</th>}
                <th>Jam</th>
                <th>Pekerjaan</th>
                <th className="num">Durasi</th>
                <th>Status</th>
                <th>Bukti</th>
                <th className="no-print"><span className="sr-only">Aksi</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr
                  key={e.id}
                  className={
                    [
                      e.running ? "running" : dimDone && e.status === "Selesai" ? "done" : "",
                      pickRow(e) ? "pick" : "",
                      pickRow(e) && e.id === selectedId ? "sel" : "",
                    ].filter(Boolean).join(" ") || undefined
                  }
                  {...(pickRow(e)
                    ? {
                        tabIndex: 0,
                        title: "Tampilkan di panel Sedang dikerjakan",
                        "aria-current": e.id === selectedId ? ("true" as const) : undefined,
                        onClick: (ev: React.MouseEvent) => {
                          if ((ev.target as HTMLElement).closest("button, a, input, select, textarea")) return;
                          onSelectRunning?.(e.id);
                          scrollToTimerOnPhone();
                        },
                        onKeyDown: (ev: React.KeyboardEvent) => {
                          if (ev.target === ev.currentTarget && (ev.key === "Enter" || ev.key === " ")) {
                            ev.preventDefault();
                            onSelectRunning?.(e.id);
                            scrollToTimerOnPhone();
                          }
                        },
                      }
                    : {})}
                >
                  {showDate && <td data-label="Tanggal">{formatDateShort(e.date)}</td>}
                  {showPerson && <td data-label="Nama">{e.name}</td>}
                  <td data-label="Jam" className="tnum">
                    {e.sessions ? (
                      <>
                        {e.sessions.map((s, i) => <div key={i}>{s}</div>)}
                        <div className="sub">Total {e.hours === null ? "berjalan" : formatHours(e.hours)}</div>
                      </>
                    ) : entryTimeRange(e)}
                  </td>
                  <td data-label="Pekerjaan" className="clip">
                    <b style={{ fontWeight: 600 }}>{e.activity}</b>
                    <div>
                      {e.description}
                      {canChange(e) && (
                        <button
                          type="button"
                          className="edit-mini no-print no-present"
                          aria-label={`Edit judul dan keterangan ${rowContext(e)}`}
                          onClick={() => setTextId(e.id)}
                        >
                          Edit
                        </button>
                      )}
                    </div>
                    <ProgressMini items={e.progress} done={e.status === "Selesai"} />
                    {e.note && <div className="sub">Catatan: {e.note}</div>}
                    {e.source === "koreksi" && (
                      <div className="sub" title={e.updatedAt}>Dikoreksi: {e.correctionReason}</div>
                    )}
                    {e.source === "manual" && e.correctionReason && (
                      <div className="sub" title={e.updatedAt}>Diisi manual: {e.correctionReason}</div>
                    )}
                  </td>
                  <td data-label="Durasi" className="num">{e.hours === null ? "—" : formatHours(e.hours)}</td>
                  <td data-label="Status"><span className={`mark ${e.status.toLowerCase()}`}>{e.status}</span></td>
                  <td data-label="Bukti" className="links">
                    {e.links.length === 0 ? (
                      <span className="sub">Belum ada</span>
                    ) : e.links.length === 1 ? (
                      <a href={e.links[0]} target="_blank" rel="noopener noreferrer" aria-label={`${evidenceLabels(e.links, uploadedKinds)[0]}, ${rowContext(e)}`}>
                        {evidenceLabels(e.links, uploadedKinds)[0]}
                      </a>
                    ) : (
                      <button
                        type="button"
                        className="btn small links-btn"
                        aria-label={`${e.links.length} bukti, ${rowContext(e)}`}
                        onClick={() => setLinksId(e.id)}
                        title="Lihat semua bukti"
                      >
                        Bukti <span className="cnt">{e.links.length}</span>
                      </button>
                    )}
                  </td>
                  <td className="act no-print">
                    <div className="row-acts">
                      {canChange(e) && onFinish && e.running && e.name === viewerName && e.date === today && (
                        <button className="btn small stop wide" aria-label={`Akhiri pekerjaan ${rowContext(e)}`} onClick={() => onFinish(e.id)}>Akhiri pekerjaan</button>
                      )}
                      {allowContinue && e.status === "Tertunda" && e.name === viewerName && e.endSecs !== null && (
                        <>
                          <button
                            className="btn small go mulai wide"
                            aria-label={`Teruskan ${rowContext(e)}`}
                            disabled={cont.pending}
                            title="Buka timer baru untuk melanjutkan pekerjaan ini"
                            onClick={() => { setContinuingId(e.id); cont.run(() => continueEntryAction(e.id), scrollToTimerOnPhone, { success: "Pekerjaan diteruskan, timer berjalan." }); }}
                          >
                            Teruskan
                          </button>
                          {continuingId === e.id && cont.errors.form && <p className="err" role="alert">{cont.errors.form}</p>}
                        </>
                      )}
                      <div className="acts-cols">
                        <div className="acts-col">
                          {(e.progress.length > 0 || (canChange(e) && e.running)) && (
                            <button className="btn small" aria-label={`Update progress ${rowContext(e)}`} onClick={() => setProgressId(e.id)}>
                              Update Progress
                              {e.progress.length > 0 && <span className="cnt">{e.progress.length}</span>}
                            </button>
                          )}
                          {canChange(e) && (
                            <button className="btn small" aria-label={`Upload evidence ${rowContext(e)}`} onClick={() => setEvidenceId(e.id)}>Upload Evidence</button>
                          )}
                        </div>
                        {canChange(e) && (
                          <div className="acts-col">
                            <button className="btn small" aria-label={`Koreksi ${rowContext(e)}`} onClick={() => setEditingId(e.id)}>Koreksi</button>
                            <button className="btn small danger" aria-label={`Hapus ${rowContext(e)}`} onClick={() => setDeletingId(e.id)}>Hapus</button>
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <EditTextDialog entry={byId(textId)} activities={activities} onClose={() => setTextId(null)} />
      <EntryEditor
        open={creating || editingId !== null}
        onClose={() => { setCreating(false); setEditingId(null); }}
        entry={byId(editingId)}
        activities={activities}
        today={today}
        peopleChoices={canEditAll ? editableNames : []}
        defaultName={viewerName}
        canContinue={(() => { const e = byId(editingId); return !!e && !!allowContinue && (e.status === "Selesai" || e.status === "Tertunda") && e.name === viewerName && e.endSecs !== null; })()}
      />
      <ProgressDialog
        entry={byId(progressId)}
        canChange={(() => { const e = byId(progressId); return e ? canChange(e) : false; })()}
        today={today}
        onClose={() => setProgressId(null)}
      />
      <Dialog
        open={linksId !== null}
        onClose={() => setLinksId(null)}
        title="Bukti pekerjaan"
        description={byId(linksId)?.description}
        footer={<button className="btn" onClick={() => setLinksId(null)}>Tutup</button>}
      >
        <ol className="links-list">
          {(() => {
            const links = byId(linksId)?.links ?? [];
            const labels = evidenceLabels(links, uploadedKinds);
            return links.map((l, i) => (
              <li key={l}>
                <a href={l} target="_blank" rel="noopener noreferrer">{labels[i]}</a>
                <span className="sub">{l}</span>
              </li>
            ));
          })()}
        </ol>
      </Dialog>
      <EvidenceDialog
        entry={byId(evidenceId)}
        onClose={() => setEvidenceId(null)}
        kinds={uploadedKinds}
        onUploaded={(id, url, kind) => {
          setUploadedLinks((all) => ({ ...all, [id]: [...(all[id] ?? []), url] }));
          setUploadedKinds((all) => ({ ...all, [url]: kind }));
        }}
      />
      <DeleteEntryDialog entry={byId(deletingId)} onClose={() => setDeletingId(null)} />
    </>
  );
}
