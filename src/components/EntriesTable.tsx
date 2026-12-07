"use client";

import { useEffect, useState } from "react";
import { formatClock, formatDateShort, formatHours } from "@/lib/time";
import type { ActivityOption } from "./ActivitySelect";
import { Dialog } from "./Dialog";
import { ProgressDialog, ProgressMini } from "./ProgressLog";
import { DeleteEntryDialog, EntryEditor, EvidenceDialog, type EntryRow } from "./EntryDialogs";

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
  dimDone = false,
  onFinish,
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
  /** Baris Selesai ditampilkan abu-abu (tidak terlalu pudar); tombol aksinya tetap jelas. */
  dimDone?: boolean;
  /** Akhiri pekerjaan yang sedang berjalan (hanya milik sendiri, hari ini). */
  onFinish?: (id: string) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [evidenceId, setEvidenceId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [progressId, setProgressId] = useState<string | null>(null);
  const [linksId, setLinksId] = useState<string | null>(null);

  useEffect(() => {
    if (requestEdit) setEditingId(requestEdit.id);
  }, [requestEdit]);

  const byId = (id: string | null) => entries.find((e) => e.id === id) ?? null;
  const canChange = (e: EntryRow) => canEditAll || e.name === viewerName;

  return (
    <>
      {allowCreate && (
        <div className="no-print no-present" style={{ display: "flex", justifyContent: "flex-end", padding: "0 18px 10px" }}>
          <button className="btn small" onClick={() => setCreating(true)}>Isi pekerjaan terlewat</button>
        </div>
      )}
      {entries.length === 0 ? (
        <div className="empty">
          <b>{emptyTitle}</b>
          {emptyHint}
        </div>
      ) : (
        <div className="scroll">
          <table className="t">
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
              {entries.map((e) => (
                <tr key={e.id} className={e.running ? "running" : dimDone && e.status === "Selesai" ? "done" : undefined}>
                  {showDate && <td>{formatDateShort(e.date)}</td>}
                  {showPerson && <td>{e.name}</td>}
                  <td style={{ whiteSpace: "nowrap" }}>
                    {e.startSecs !== null ? formatClock(e.startSecs) : "—"}
                    {"–"}
                    {e.endSecs !== null ? formatClock(e.endSecs) : e.running ? "berjalan" : "—"}
                  </td>
                  <td className="clip">
                    <b style={{ fontWeight: 600 }}>{e.activity}</b>
                    <div>{e.description}</div>
                    <ProgressMini items={e.progress} />
                    {e.note && <div className="sub">Catatan: {e.note}</div>}
                    {e.source === "koreksi" && (
                      <div className="sub" title={e.updatedAt}>Dikoreksi: {e.correctionReason}</div>
                    )}
                    {e.source === "manual" && e.correctionReason && (
                      <div className="sub" title={e.updatedAt}>Diisi manual: {e.correctionReason}</div>
                    )}
                  </td>
                  <td className="num">{e.hours === null ? "—" : formatHours(e.hours)}</td>
                  <td><span className={`mark ${e.status.toLowerCase()}`}>{e.status}</span></td>
                  <td className="links">
                    {e.links.length === 0 ? (
                      <span className="sub">Belum ada</span>
                    ) : e.links.length === 1 ? (
                      <a href={e.links[0]} target="_blank" rel="noopener noreferrer">Bukti</a>
                    ) : (
                      <button type="button" className="btn small links-btn" onClick={() => setLinksId(e.id)} title="Lihat semua bukti">
                        Bukti <span className="cnt">{e.links.length}</span>
                      </button>
                    )}
                  </td>
                  <td className="no-print">
                    <div className="row-acts">
                      {canChange(e) && onFinish && e.running && e.name === viewerName && e.date === today && (
                        <button className="btn small stop wide" onClick={() => onFinish(e.id)}>Akhiri pekerjaan</button>
                      )}
                      <div className="acts-cols">
                        <div className="acts-col">
                          {(e.progress.length > 0 || (canChange(e) && e.running)) && (
                            <button className="btn small" onClick={() => setProgressId(e.id)}>
                              Update Progress
                              {e.progress.length > 0 && <span className="cnt">{e.progress.length}</span>}
                            </button>
                          )}
                          {canChange(e) && (
                            <button className="btn small" onClick={() => setEvidenceId(e.id)}>Upload Evidence</button>
                          )}
                        </div>
                        {canChange(e) && (
                          <div className="acts-col">
                            <button className="btn small" onClick={() => setEditingId(e.id)}>Koreksi</button>
                            <button className="btn small danger" onClick={() => setDeletingId(e.id)}>Hapus</button>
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

      <EntryEditor
        open={creating || editingId !== null}
        onClose={() => { setCreating(false); setEditingId(null); }}
        entry={byId(editingId)}
        activities={activities}
        today={today}
        peopleChoices={canEditAll ? editableNames : []}
        defaultName={viewerName}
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
          {(byId(linksId)?.links ?? []).map((l, i) => (
            <li key={l}>
              <a href={l} target="_blank" rel="noopener noreferrer">Bukti {i + 1}</a>
              <span className="sub">{l}</span>
            </li>
          ))}
        </ol>
      </Dialog>
      <EvidenceDialog entry={byId(evidenceId)} onClose={() => setEvidenceId(null)} />
      <DeleteEntryDialog entry={byId(deletingId)} onClose={() => setDeletingId(null)} />
    </>
  );
}
