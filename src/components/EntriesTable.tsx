"use client";

import { useEffect, useState } from "react";
import { formatDateShort, formatHours } from "@/lib/time";
import type { ActivityOption } from "./ActivitySelect";
import {
  DeleteEntryDialog,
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
  const [uploadedKinds, setUploadedKinds] = useState<Record<string, EvidenceLabelKind>>({});

  useEffect(() => {
    if (requestEdit) setEditingId(requestEdit.id);
  }, [requestEdit]);

  const rows = entries.map((e) => {
    const extra = (uploadedLinks[e.id] ?? []).filter((l) => !e.links.includes(l));
    return extra.length === 0 ? e : { ...e, links: [...e.links, ...extra] };
  });
  const byId = (id: string | null) => rows.find((e) => e.id === id) ?? null;
  const canChange = (e: EntryRow) => canEditAll || e.name === viewerName;
  const tableName = showDate ? "Tabel riwayat pekerjaan" : "Tabel pekerjaan hari ini";
  // Nama aksesibel tombol/tautan: label yang terlihat di depan, lalu pekerjaan mana (sama untuk semua baris Riwayat).
  const rowContext = (e: EntryRow) =>
    [e.activity, showDate ? formatDateShort(e.date) : "", entryTimeRange(e), showPerson ? e.name : ""].filter(Boolean).join(", ");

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
                <tr key={e.id} className={e.running ? "running" : undefined}>
                  {showDate && <td data-label="Tanggal">{formatDateShort(e.date)}</td>}
                  {showPerson && <td data-label="Nama">{e.name}</td>}
                  <td data-label="Jam" className="tnum">{entryTimeRange(e)}</td>
                  <td data-label="Pekerjaan" className="clip">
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
                  <td data-label="Durasi" className="num">{e.hours === null ? "—" : formatHours(e.hours)}</td>
                  <td data-label="Status"><span className={`mark ${e.status.toLowerCase()}`}>{e.status}</span></td>
                  <td data-label="Bukti" className="links">
                    {e.links.length === 0 ? (
                      <span className="sub">Belum ada</span>
                    ) : (
                      evidenceLabels(e.links, uploadedKinds).map((label, i) => (
                        <a
                          key={e.links[i]}
                          href={e.links[i]}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`${label}, ${rowContext(e)}`}
                        >
                          {label}
                        </a>
                      ))
                    )}
                  </td>
                  <td className="act no-print">
                    {canChange(e) && (
                      <div className="row">
                        <button className="btn small" aria-label={`Bukti ${rowContext(e)}`} onClick={() => setEvidenceId(e.id)}>Bukti</button>
                        <button className="btn small" aria-label={`Koreksi ${rowContext(e)}`} onClick={() => setEditingId(e.id)}>Koreksi</button>
                        <button className="btn small danger" aria-label={`Hapus ${rowContext(e)}`} onClick={() => setDeletingId(e.id)}>Hapus</button>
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
