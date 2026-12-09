"use client";

import { useState } from "react";
import { addAgendaAction } from "@/app/actions";
import { MAX_AGENDA_DAYS_AHEAD, MAX_AGENDA_TITLE } from "@/domain/validate";
import { addDays, formatDateShort } from "@/lib/time";
import { ActivitySelect, type ActivityOption } from "./ActivitySelect";
import { Dialog, Field } from "./Dialog";
import { useRunner } from "./use-runner";

/** Dialog "Tambah agenda" (hanya Admin): agenda masuk Hari ini / Minggu ini / Bulan ini / Mendatang menurut tanggalnya. */
export function AddAgendaDialog({
  open,
  onClose,
  activities,
  people,
  meName,
  today,
}: {
  open: boolean;
  onClose: () => void;
  activities: readonly ActivityOption[];
  /** Nama anggota tim yang aktif. */
  people: readonly string[];
  meName: string;
  today: string;
}) {
  const add = useRunner();
  const [title, setTitle] = useState("");
  const [activity, setActivity] = useState("");
  const [start, setStart] = useState("");
  const [due, setDue] = useState(today);
  const [output, setOutput] = useState("");
  const [owners, setOwners] = useState(meName);
  const others = people.filter((n) => n !== meName);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Tambah agenda"
      description="Agenda muncul di Agenda kerja sesuai tanggalnya: Hari ini, Minggu ini, Bulan ini, atau Agenda Mendatang."
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={add.pending}>Tutup</button>
          <button
            className="btn go"
            disabled={add.pending}
            onClick={() =>
              add.run(
                () => addAgendaAction({ title, activity, start, due, output, owners }),
                () => { setTitle(""); setActivity(""); setStart(""); setOutput(""); setDue(today); onClose(); },
                { success: `Agenda tersimpan untuk ${formatDateShort(due)}.`, refreshOnError: true, refresh: false },
              )
            }
          >
            {add.pending ? "Menyimpan…" : "Simpan agenda"}
          </button>
        </>
      }
    >
      <Field label="Judul agenda" error={add.errors.title}>
        <input value={title} maxLength={MAX_AGENDA_TITLE} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="Kegiatan" error={add.errors.activity}>
        <ActivitySelect value={activity} onChange={setActivity} options={activities} />
      </Field>
      <Field label="Tenggat" error={add.errors.due} hint={`Paling lambat ${MAX_AGENDA_DAYS_AHEAD} hari dari hari ini.`}>
        <input type="date" value={due} min={today} max={addDays(today, MAX_AGENDA_DAYS_AHEAD)} onChange={(e) => setDue(e.target.value)} />
      </Field>
      <Field label="Mulai (opsional)" error={add.errors.start} hint="Isi bila agenda berlangsung beberapa hari; kosong berarti satu tanggal.">
        <input type="date" value={start} max={due || undefined} onChange={(e) => setStart(e.target.value)} />
      </Field>
      <Field label="Penanggung jawab" error={add.errors.owners}>
        <select value={owners} onChange={(e) => setOwners(e.target.value)}>
          <option value={meName}>{meName} (saya)</option>
          {others.map((n) => <option key={n} value={n}>{n}</option>)}
          <option value="Division Head;Analyst">Semua (Division Head dan Analyst)</option>
        </select>
      </Field>
      <Field label="Output (opsional)" error={add.errors.output}>
        <textarea value={output} maxLength={500} onChange={(e) => setOutput(e.target.value)} />
      </Field>
      {add.errors.form && <p className="err" role="alert">{add.errors.form}</p>}
    </Dialog>
  );
}
