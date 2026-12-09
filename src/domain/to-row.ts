import type { EntryView } from "./types";

/** The slice of an entry the browser needs: no row numbers, no server timestamps. */
export function toEntryRow(e: EntryView) {
  return {
    id: e.id,
    date: e.date,
    name: e.name,
    activity: e.activity,
    description: e.description,
    startSecs: e.startSecs,
    endSecs: e.endSecs,
    hours: e.realHours === undefined ? e.hours : e.realHours,
    status: e.status,
    links: e.links,
    note: e.note,
    group: e.group,
    kind: e.kind,
    running: e.running,
    source: e.source,
    correctionReason: e.correctionReason,
    updatedAt: e.updatedAt,
    progress: e.progress,
  };
}
