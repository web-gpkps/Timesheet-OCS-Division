"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { agendaResetAction, agendaStartAction, agendaStatusAction, rutinDoneAction, startAction, type ActionResult } from "@/app/actions";
import { agendaWindows, dueLabel, isPeriod, type AgendaStatus, type Routine } from "@/domain/jadwal";
import { formatDateShort, monthName, monthOf } from "@/lib/time";
import { scrollToTimerOnPhone } from "@/lib/scroll-timer";
import { AddAgendaDialog } from "./AddAgendaDialog";
import type { ActivityOption } from "./ActivitySelect";
import { ScopeToggle, type Scope } from "./ScopeToggle";
import { useRunner } from "./use-runner";
import type { RunningInfo } from "./TimerPanel";

export interface AgendaItem {
  id: string;
  start: string;
  due: string;
  title: string;
  bab: string;
  sub: string;
  output: string;
  status: AgendaStatus;
  /** Tanggal selesai (YYYY-MM-DD), kosong bila belum Selesai. */
  doneDate: string;
  note: string;
  /** Anggota rangkaian bulanan: setelah Selesai tetap tampil (abu-abu, dicoret) sampai bulannya lewat. */
  series: boolean;
  /** Milik pengguna ini; false = milik anggota tim lain (hanya terlihat oleh manajer). */
  mine: boolean;
  /** Boleh mengubah status (pemilik atau Admin Analyst). */
  canAct: boolean;
  /** Boleh mengembalikan agenda yang sudah Selesai (hanya Admin Analyst). */
  canRestore: boolean;
  runningId?: string;
}

type TabKey = "hari" | "minggu" | "bulan" | "mendatang" | "selesai";

/** Rutin yang sudah dicentang (periode lalu maupun berjalan), untuk menu Selesai. */
export interface RoutineHistoryItem {
  id: string;
  title: string;
  frequency: "Harian" | "Mingguan";
  /** Tanggal (Harian) atau Senin pekan itu (Mingguan). */
  period: string;
  doneAt: string;
}

/** Tindakan yang menunggu konfirmasi pada satu agenda (cegah salah pencet). */
type Confirm = { id: string; kind: "Selesai" | "Tunda" | "Kembali" };

const SEARCH_LIMIT = 60;

const CONFIRM_TEXT: Record<Confirm["kind"], { ask: string; yes: string }> = {
  Selesai: { ask: "Tandai agenda ini selesai?", yes: "Ya, selesai" },
  Tunda: { ask: "Tunda agenda ini?", yes: "Ya, tunda" },
  Kembali: {
    ask: "Kembalikan ke belum mulai? Timer agenda ini yang masih berjalan ikut dibatalkan.",
    yes: "Ya, kembalikan",
  },
};

const TAB_LABEL: Record<TabKey, string> = {
  hari: "Hari ini / Daily",
  minggu: "Minggu ini / Weekly",
  bulan: "Bulan ini / Monthly",
  mendatang: "Agenda Mendatang",
  selesai: "Selesai",
};

/** Garis pemisah tipis sebelum tab ini: rutin dan jadwal berjalan | agenda jauh | arsip. */
const SEP_BEFORE: readonly TabKey[] = ["mendatang", "selesai"];

function monthTitle(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return `${monthName(m! - 1)} ${y}`;
}

function span(a: Pick<AgendaItem, "start" | "due">): string {
  return isPeriod(a) ? `${formatDateShort(a.start)} – ${formatDateShort(a.due)}` : formatDateShort(a.due);
}

/** Agenda bertanggal (tab Jadwal) dan kegiatan rutin: daftar hari ini, minggu ini, mendatang, dan terlambat. */
export function AgendaPanel({
  agenda,
  routines,
  routineHistory,
  today,
  scope,
  onScopeChange,
  canAdd = false,
  activities = [],
  people = [],
  meName = "",
  runnings,
  onSelectRunning,
  onFinish,
}: {
  agenda: readonly AgendaItem[];
  routines: readonly Routine[];
  routineHistory: readonly RoutineHistoryItem[];
  today: string;
  /** Cakupan dikendalikan induk (TodayBoard) supaya Agenda kerja dan Pekerjaan hari ini memakai pilihan yang sama. */
  scope: Scope;
  onScopeChange: (s: Scope) => void;
  /** Hanya Admin: tombol Tambah agenda. */
  canAdd?: boolean;
  activities?: readonly ActivityOption[];
  people?: readonly string[];
  meName?: string;
  runnings: readonly RunningInfo[];
  onSelectRunning: (id: string) => void;
  onFinish: (id: string) => void;
}) {
  const [addOpen, setAddOpen] = useState(false);
  const act = useRunner();
  const [actingId, setActingId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  // Rutin yang sedang diminta konfirmasi pembatalan centang selesainya.
  const [undo, setUndo] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const selectRunning = (id: string) => {
    onSelectRunning(id);
    scrollToTimerOnPhone();
  };
  const openAgenda = (agenda: AgendaItem) => {
    if (agenda.runningId) {
      selectRunning(agenda.runningId);
      return;
    }
    run(agenda.id, () => agendaStartAction(agenda.id), scrollToTimerOnPhone);
  };
  const hasOthers = agenda.some((a) => !a.mine);
  const visible = useMemo(() => (scope === "mine" ? agenda.filter((a) => a.mine) : agenda), [agenda, scope]);
  const windows = useMemo(() => agendaWindows(visible, today), [visible, today]);
  // Hari ini: hari-H (kuning) paling atas, lalu Overdue (merah muda) yang menempel di sini sampai dikerjakan, lalu yang sudah selesai (abu-abu).
  const hariOpen = windows.hariIni.filter((a) => a.status !== "Selesai");
  const hariDone = windows.hariIni.filter((a) => a.status === "Selesai");
  const lists: Record<TabKey, AgendaItem[]> = {
    hari: [...hariOpen, ...windows.terlambat, ...hariDone],
    minggu: windows.mingguIni,
    bulan: windows.bulanIni,
    mendatang: windows.mendatang,
    selesai: visible.filter((a) => a.status === "Selesai").sort((a, b) => b.doneDate.localeCompare(a.doneDate) || a.id.localeCompare(b.id)),
  };
  const [tab, setTab] = useState<TabKey | null>(null);
  // HP: deretan tab bisa digeser. Penanda tepi (bayangan + panah) muncul di sisi yang masih punya tab tersembunyi.
  const tabsRef = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  // Mendatang dikelompokkan per bulan mulai; semua bulan tertutup sampai pengguna membukanya sendiri.
  const [openMonths, setOpenMonths] = useState<string[] | null>(null);
  const searchingNow = query.trim() !== "";
  useEffect(() => {
    const el = tabsRef.current;
    if (!el) return;
    const update = () => setEdge({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [searchingNow]);
  const current: TabKey = tab ?? "hari";
  const items = lists[current];
  const daily = routines.filter((r) => r.frequency === "Harian");
  const weekly = routines.filter((r) => r.frequency === "Mingguan");
  const routineList = current === "hari" ? daily : current === "minggu" ? weekly : [];
  // Angka di tab = yang masih harus dikerjakan: agenda terbuka + rutin yang belum dicentang (harian di Daily, mingguan di Weekly).
  const pending = (list: readonly AgendaItem[]): number => list.filter((a) => a.status !== "Selesai").length;
  const countOf = (key: TabKey): number =>
    key === "selesai"
      ? lists.selesai.length + routineHistory.length
      : pending(lists[key]) + (key === "hari" ? daily.filter((r) => !r.done).length : key === "minggu" ? weekly.filter((r) => !r.done).length : 0);

  const months = useMemo(() => {
    const groups = new Map<string, AgendaItem[]>();
    for (const a of lists.mendatang) {
      const key = monthOf(a.start);
      groups.set(key, [...(groups.get(key) ?? []), a]);
    }
    return [...groups.entries()];
  }, [lists.mendatang]);
  const expanded = openMonths ?? [];
  const toggleMonth = (key: string) =>
    setOpenMonths(expanded.includes(key) ? expanded.filter((k) => k !== key) : [...expanded, key]);

  // Pencarian menjangkau semua agenda (terbuka maupun Selesai) dan kegiatan rutin, bukan hanya tab yang sedang dibuka.
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const searching = tokens.length > 0;
  const hit = (text: string) => tokens.every((t) => text.toLowerCase().includes(t));
  const matchesAll = searching
    ? visible.filter((a) => hit(`${a.title} ${a.sub} ${a.bab}`)).sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id))
    : [];
  const matches = matchesAll.slice(0, SEARCH_LIMIT);
  const routineMatches = searching ? routines.filter((r) => hit(`${r.name} ${r.description}`)) : [];
  const shownItems = searching ? matches : items;
  const shownRoutines = searching ? routineMatches : routineList;
  const far = !searching && current === "mendatang";
  const row = (a: AgendaItem) => {
    const asking = confirm?.id === a.id ? confirm : null;
    const running = runnings.find((entry) => entry.id === a.runningId);
    return (
    <li key={a.id} className={a.status === "Selesai" ? (current === "selesai" || searching ? undefined : "done") : a.due < today ? "overdue" : a.status === "Tunda" ? "ditunda" : current === "hari" && !searching ? "hari-h" : undefined}>
      <div className="txt">
        {a.runningId || (a.canAct && a.status !== "Selesai") ? (
          <button type="button" className="linkbtn" disabled={act.pending} onClick={() => openAgenda(a)}>
            <b>{a.title}</b>
          </button>
        ) : <b>{a.title}</b>}
        <span>
          {span(a)} · {a.sub}
          {a.bab ? ` · ${a.bab}` : ""}
          {a.status === "Selesai" && a.doneDate ? ` · Selesai ${formatDateShort(a.doneDate)}` : ""}
        </span>
        {a.note && <span className="hint">{a.note.split("\n")[0]}</span>}
      </div>
      {asking && (
        <span className="confirm-note" role="alert">
          {CONFIRM_TEXT[asking.kind].ask}
        </span>
      )}
      {!far && a.status !== "Selesai" && a.due < today && <span className="mark overdue">Overdue</span>}
      {!far && a.status !== "Selesai" && <span className={`due${a.due < today ? " late" : a.due === today ? " hari-ini" : ""}`}>{dueLabel(a.due, today)}</span>}
      {a.status === "Berjalan" && <span className="mark proses">Berjalan</span>}
      {a.status === "Tunda" && <span className="mark tertunda">Ditunda</span>}
      {(a.status === "Selesai" ? a.canRestore : a.canAct) && (asking ? (
        <>
          <button
            className="btn small go"
            disabled={act.pending}
            onClick={() =>
              run(
                a.id,
                () => (asking.kind === "Kembali" ? agendaResetAction(a.id) : agendaStatusAction(a.id, asking.kind)),
                () => setConfirm(null),
              )
            }
          >
            {CONFIRM_TEXT[asking.kind].yes}
          </button>
          <button className="btn small" disabled={act.pending} onClick={() => setConfirm(null)}>
            Batal
          </button>
        </>
      ) : (
        <>
          {a.status !== "Selesai" && (
            <button
              className="btn small go mulai"
              disabled={act.pending}
              title={a.runningId ? "Tampilkan pekerjaan di panel timer" : "Buka timer untuk agenda ini"}
              onClick={() => openAgenda(a)}
            >
              {a.runningId ? "Pilih pekerjaan" : "Mulai"}
            </button>
          )}
          {running?.date === today && (
            <button type="button" className="btn small stop" disabled={act.pending} onClick={() => onFinish(running.id)}>
              Akhiri pekerjaan
            </button>
          )}
          {(a.status === "Belum" || a.status === "Berjalan") && (
            <button className="btn small" disabled={act.pending} onClick={() => setConfirm({ id: a.id, kind: "Tunda" })}>
              Tunda
            </button>
          )}
          {a.status !== "Belum" && (
            <button
              className={`btn small${a.status === "Selesai" ? " quiet" : ""}`}
              disabled={act.pending}
              title="Kembalikan agenda ke keadaan belum mulai"
              onClick={() => setConfirm({ id: a.id, kind: "Kembali" })}
            >
              {a.status === "Berjalan" ? "Batalkan mulai" : "Kembalikan"}
            </button>
          )}
        </>
      ))}
    </li>
    );
  };

  function run(id: string, work: () => Promise<ActionResult>, onOk?: () => void) {
    setActingId(id);
    act.run(work, onOk);
  }

  return (
    <section className="panel" aria-label="Agenda kerja">
      <header>
        <h2>Agenda kerja</h2>
        <span className="head-tools">
          {canAdd && <button className="btn small go" onClick={() => setAddOpen(true)}>Tambah agenda</button>}
          {hasOthers && (
            <ScopeToggle scope={scope} onChange={onScopeChange} label="Cakupan agenda" />
          )}
        </span>
      </header>
      {canAdd && <AddAgendaDialog open={addOpen} onClose={() => setAddOpen(false)} activities={activities} people={people} meName={meName} today={today} />}

      <div className="agenda-search">
        <input
          type="search"
          aria-label="Cari agenda"
          placeholder="Cari nama agenda atau kegiatan…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setQuery("")}
        />
        {searching && (
          <span className="note" aria-live="polite">
            {matchesAll.length + routineMatches.length} hasil
          </span>
        )}
      </div>

      <div className={`agenda-tabs-wrap${edge.left ? " more-l" : ""}${edge.right ? " more-r" : ""}`} style={{ display: searching ? "none" : undefined }}>
      <div ref={tabsRef} className="tabs agenda-tabs" role="tablist" style={{ padding: "0 12px", margin: 0 }}>
        {(Object.keys(TAB_LABEL) as TabKey[]).map((key) => (
          <Fragment key={key}>
            {SEP_BEFORE.includes(key) && <span className="tab-sep" role="separator" aria-hidden="true" />}
            <button
              role="tab"
              aria-selected={current === key}
              aria-current={current === key ? "true" : undefined}
              onClick={(e) => {
                setTab(key);
                // HP: deretan tab satu baris yang bisa digeser; tab yang dipilih digeser ke tengah supaya tetangganya kelihatan.
                if (window.matchMedia("(max-width: 640px)").matches) e.currentTarget.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
              }}
            >
              {TAB_LABEL[key]}
              <span className={`count${key === "hari" && windows.terlambat.length > 0 ? " late" : ""}`}>{countOf(key)}</span>
            </button>
          </Fragment>
        ))}
      </div>
      <span className="tabs-more l" aria-hidden="true">‹</span>
      <span className="tabs-more r" aria-hidden="true">›</span>
      </div>

      {shownItems.length === 0 && shownRoutines.length === 0 && !(current === "selesai" && !searching && routineHistory.length > 0) ? (
        <div className="empty">
          <b>
            {searching
              ? `Tidak ada agenda yang cocok dengan “${query.trim()}”.`
              : current === "hari"
                ? "Tidak ada agenda bertanggal hari ini."
                : current === "minggu"
                  ? "Tidak ada agenda lain pekan ini."
                  : current === "bulan"
                    ? "Tidak ada agenda lain sampai akhir bulan ini."
                    : current === "mendatang"
                      ? "Tidak ada agenda setelah bulan ini."
                      : "Belum ada agenda yang diselesaikan."}
          </b>
          {searching ? "Coba kata yang lebih pendek, atau hapus pencarian." : "Agenda 2027 dibaca dari tab Jadwal di Database."}
        </div>
      ) : (
        <ul className="todo agenda">
          {far
            ? months.map(([key, list]) => {
                const open = expanded.includes(key);
                return (
                  <Fragment key={key}>
                    <li className="fold">
                      <button aria-expanded={open} onClick={() => toggleMonth(key)}>
                        <span className="caret" aria-hidden="true">▸</span>
                        {monthTitle(key)}
                        <span className="n">{list.length} agenda</span>
                      </button>
                    </li>
                    {open && list.map(row)}
                  </Fragment>
                );
              })
            : shownItems.map(row)}
          {searching && matchesAll.length > matches.length && (
            <li className="group-label">Menampilkan {matches.length} dari {matchesAll.length} agenda. Persempit kata pencarian.</li>
          )}
          {shownRoutines.length > 0 && (
            <>
              <li className="group-label">
                {searching
                  ? "Kegiatan rutin"
                  : current === "hari"
                    ? "Rutin harian (muncul setiap hari)"
                    : "Rutin mingguan (muncul setiap pekan)"}
              </li>
              {shownRoutines.map((r) => {
                const running = runnings.find((entry) => entry.activity === r.name && entry.description === r.description);
                const startRoutine = () => {
                  if (running) {
                    selectRunning(running.id);
                    return;
                  }
                  setActingId(r.name);
                  act.run(() => startAction({ activity: r.name, description: r.description }), scrollToTimerOnPhone);
                };
                return (
                <li key={r.code || r.name} className={r.done ? "done" : undefined}>
                  <div className="txt">
                    {!r.done || running ? (
                      <button type="button" className="linkbtn" disabled={act.pending} onClick={startRoutine}>
                        <b>{r.name}</b>
                      </button>
                    ) : <b>{r.name}</b>}
                    <span>{r.description}</span>
                  </div>
                  <span className="chip">{r.frequency}</span>
                  {running?.date === today && (
                    <button type="button" className="btn small stop" disabled={act.pending} onClick={() => onFinish(running.id)}>
                      Akhiri pekerjaan
                    </button>
                  )}
                  {r.done ? (
                    undo === (r.code || r.name) ? (
                      <>
                        <span className="confirm-note" role="alert">
                          Batalkan tanda selesai? Kegiatan ini kembali belum selesai untuk {r.frequency === "Harian" ? "hari ini" : "pekan ini"}.
                        </span>
                        <button
                          className="btn small go"
                          disabled={act.pending}
                          onClick={() => {
                            setActingId(r.name);
                            act.run(() => rutinDoneAction(r.code, false), () => setUndo(null));
                          }}
                        >
                          Ya, urungkan
                        </button>
                        <button className="btn small" disabled={act.pending} onClick={() => setUndo(null)}>
                          Batal
                        </button>
                      </>
                    ) : (
                      <button
                        className="btn small quiet"
                        disabled={act.pending}
                        title="Batalkan tanda selesai untuk periode ini (akan diminta konfirmasi)"
                        onClick={() => setUndo(r.code || r.name)}
                      >
                        Urungkan
                      </button>
                    )
                  ) : (
                    <button
                      className="btn small go mulai"
                      disabled={act.pending}
                      onClick={startRoutine}
                    >
                      {running ? "Pilih pekerjaan" : "Mulai"}
                    </button>
                  )}
                </li>
                );
              })}
            </>
          )}
          {current === "selesai" && !searching && routineHistory.length > 0 && (
            <>
              <li className="group-label">Rutin yang sudah dicentang</li>
              {routineHistory.map((h) => (
                <li key={h.id}>
                  <div className="txt">
                    <b>{h.title}</b>
                    <span>
                      {h.frequency === "Harian" ? formatDateShort(h.period) : `Pekan ${formatDateShort(h.period)}`} · dicentang {h.doneAt.slice(0, 16)}
                    </span>
                  </div>
                  <span className="chip">{h.frequency}</span>
                </li>
              ))}
            </>
          )}
        </ul>
      )}
      {act.errors.form && actingId && (
        <p className="err" role="alert" style={{ padding: "0 18px 14px" }}>
          {act.errors.form}
        </p>
      )}
    </section>
  );
}
