"use client";

import { useEffect, useState } from "react";
import { formatClock, formatDateShort, formatHours } from "@/lib/time";
import type { ActivityOption } from "./ActivitySelect";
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
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [evidenceId, setEvidenceId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  // Links this browser just uploaded, until the server's data includes them.
  const [uploadedLinks, setUploadedLinks] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (requestEdit) setEditingId(requestEdit.id);
  }, [requestEdit]);

  const rows = entries.map((e) => {
    const extra = (uploadedLinks[e.id] ?? []).filter((l) => !e.links.includes(l));
    return extra.length === 0 ? e : { ...e, links: [...e.links, ...extra] };
  });
  const byId = (id: string | null) => rows.find((e) => e.id === id) ?? null;
  const canChange = (e: EntryRow) => canEditAll || e.name === viewerName;

  return (
    <>
      {allowCreate && (
        <div className="no-print" style={{ display: "flex", justifyContent: "flex-end", padding: "0 18px 10px" }}>
          <button className="btn small" onClick={() => setCreating(true)}>Isi pekerjaan terlewat</button>
        </div>
      )}
      {rows.length === 0 ? (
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
              {rows.map((e) => (
                <tr key={e.id} className={e.running ? "running" : undefined}>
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
                    ) : (
                      e.links.map((l, i) => (
                        <a key={l} href={l} target="_blank" rel="noopener noreferrer">Bukti {i + 1}</a>
                      ))
                    )}
                  </td>
                  <td className="no-print" style={{ whiteSpace: "nowrap" }}>
                    {canChange(e) && (
                      <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                        <button className="btn small" onClick={() => setEvidenceId(e.id)}>Bukti</button>
                        <button className="btn small" onClick={() => setEditingId(e.id)}>Koreksi</button>
                        <button className="btn small danger" onClick={() => setDeletingId(e.id)}>Hapus</button>
                      </div>
                    )}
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
      <EvidenceDialog
        entry={byId(evidenceId)}
        onClose={() => setEvidenceId(null)}
        onUploaded={(id, url) =>
          setUploadedLinks((all) => ({ ...all, [id]: [...(all[id] ?? []), url] }))
        }
      />
      <DeleteEntryDialog entry={byId(deletingId)} onClose={() => setDeletingId(null)} />
    </>
  );
}
