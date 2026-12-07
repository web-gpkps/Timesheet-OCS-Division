"use client";

import { useState } from "react";
import {
  addHolidayAction,
  deleteActivityAction,
  deleteHolidayAction,
  resetPinAction,
  saveActivityAction,
  savePersonAction,
} from "@/app/actions";
import { formatDateShort } from "@/lib/time";
import { Dialog, Field } from "./Dialog";
import { useRunner } from "./use-runner";

export interface PersonRow {
  name: string;
  jabatan: string;
  hoursPerDay: number;
  role: "head" | "admin" | "analyst" | null;
  active: boolean;
  hasPin: boolean;
  mustChangePin: boolean;
}
export interface ActivityRow {
  name: string;
  code: string;
  group: string;
  description: string;
  frequency: string;
}
export interface HolidayRow {
  date: string;
  name: string;
  kind: string;
}

const ROLE_OPTIONS = [
  { value: "head", label: "Division Head" },
  { value: "admin", label: "Admin Analyst" },
  { value: "analyst", label: "Analyst" },
] as const;

const randomPin = (): string => {
  for (;;) {
    const n = 100_000 + (crypto.getRandomValues(new Uint32Array(1))[0]! % 900_000);
    const pin = String(n);
    if (!/^(\d)\1{5}$/.test(pin) && pin !== "123456" && pin !== "654321") return pin;
  }
};

// ── People ────────────────────────────────────────────────────────────────

export function PeoplePanel({ people, viewerName }: { people: readonly PersonRow[]; viewerName: string }) {
  const [editing, setEditing] = useState<PersonRow | "new" | null>(null);
  const [pinFor, setPinFor] = useState<PersonRow | null>(null);

  return (
    <section className="panel">
      <header>
        <h2>Pegawai dan akses</h2>
        <button className="btn small" onClick={() => setEditing("new")}>Tambah pegawai</button>
      </header>
      <div className="scroll">
        <table className="t">
          <thead>
            <tr><th>Nama</th><th>Jabatan</th><th>Peran</th><th className="num">Jam/hari</th><th>Akun</th><th /></tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.name}>
                <td><b style={{ fontWeight: 600 }}>{p.name}</b></td>
                <td>{p.jabatan}</td>
                <td>{ROLE_OPTIONS.find((r) => r.value === p.role)?.label ?? <span className="sub">belum ada akun</span>}</td>
                <td className="num">{p.hoursPerDay}</td>
                <td>
                  {!p.role ? <span className="sub">—</span> : !p.active ? <span className="mark tertunda">Nonaktif</span> : p.hasPin ? (
                    <span className="mark selesai">{p.mustChangePin ? "PIN menunggu diganti" : "Aktif"}</span>
                  ) : <span className="mark proses">Belum punya PIN</span>}
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                    <button className="btn small" onClick={() => setEditing(p)}>Ubah</button>
                    <button
                      className="btn small"
                      disabled={!p.role || ((p.role === "head" || p.role === "admin") && p.name !== viewerName)}
                      title={(p.role === "head" || p.role === "admin") && p.name !== viewerName ? "PIN manajer hanya bisa diganti pemiliknya" : undefined}
                      onClick={() => setPinFor(p)}
                    >
                      Atur PIN
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note" style={{ padding: "4px 18px 14px" }}>
        Maksimal 8 pegawai, sesuai rumus di Database. Pegawai yang keluar dinonaktifkan, bukan dihapus,
        agar pekerjaan lamanya tetap tercatat atas namanya.
      </p>
      <PersonDialog target={editing} onClose={() => setEditing(null)} />
      <PinDialog person={pinFor} onClose={() => setPinFor(null)} viewerName={viewerName} />
    </section>
  );
}

function PersonDialog({ target, onClose }: { target: PersonRow | "new" | null; onClose: () => void }) {
  const { pending, errors, run, clear } = useRunner();
  const existing = target && target !== "new" ? target : null;
  const [seen, setSeen] = useState<unknown>(null);
  const [name, setName] = useState("");
  const [jabatan, setJabatan] = useState("");
  const [hours, setHours] = useState("6");
  const [role, setRole] = useState("analyst");
  const [active, setActive] = useState(true);

  if (target !== seen) {
    setSeen(target);
    if (target) {
      clear();
      setName(existing?.name ?? "");
      setJabatan(existing?.jabatan ?? "Customer Service Analyst");
      setHours(String(existing?.hoursPerDay ?? 6));
      setRole(existing?.role ?? "analyst");
      setActive(existing?.active ?? true);
    }
  }

  return (
    <Dialog
      open={target !== null}
      onClose={onClose}
      title={existing ? `Ubah ${existing.name}` : "Tambah pegawai"}
      description={existing ? "Nama tidak bisa diubah karena menjadi penghubung ke pekerjaan dan rumus di Database." : "PIN diatur setelah pegawai disimpan."}
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={pending}>Batal</button>
          <button
            className="btn go"
            disabled={pending}
            onClick={() => run(() => savePersonAction({ existing: existing?.name, name, jabatan, hoursPerDay: Number(hours), role, active }), onClose)}
          >
            {pending ? "Menyimpan…" : "Simpan"}
          </button>
        </>
      }
    >
      <Field label="Nama lengkap">
        <input value={name} onChange={(e) => setName(e.target.value)} readOnly={!!existing} maxLength={60} />
      </Field>
      <Field label="Jabatan" hint="Harus memuat kata Head atau Analyst.">
        <input value={jabatan} onChange={(e) => setJabatan(e.target.value)} />
      </Field>
      <div className="two">
        <Field label="Peran di aplikasi">
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            {ROLE_OPTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </Field>
        <Field label="Jam efektif per hari">
          <input type="number" min={1} max={12} step={0.5} value={hours} onChange={(e) => setHours(e.target.value)} />
        </Field>
      </div>
      <Field label="Status akun">
        <select value={active ? "1" : "0"} onChange={(e) => setActive(e.target.value === "1")}>
          <option value="1">Aktif</option>
          <option value="0">Nonaktif (tidak bisa masuk)</option>
        </select>
      </Field>
      {errors.form && <p className="err" role="alert">{errors.form}</p>}
    </Dialog>
  );
}

function PinDialog({ person, onClose, viewerName }: { person: PersonRow | null; onClose: () => void; viewerName: string }) {
  const { pending, errors, run, clear } = useRunner();
  const [pin, setPin] = useState("");
  const [seen, setSeen] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  if ((person?.name ?? null) !== seen) {
    setSeen(person?.name ?? null);
    clear();
    setPin("");
    setDone(false);
  }
  const own = person?.name === viewerName;

  return (
    <Dialog
      open={person !== null}
      onClose={onClose}
      title={`Atur PIN ${person?.name ?? ""}`}
      description={own ? "PIN baru langsung berlaku." : "Pegawai wajib menggantinya saat masuk pertama kali."}
      footer={
        done ? (
          <button className="btn go" onClick={onClose}>Selesai</button>
        ) : (
          <>
            <button className="btn" onClick={onClose} disabled={pending}>Batal</button>
            <button className="btn go" disabled={pending || pin.length !== 6} onClick={() => person && run(() => resetPinAction(person.name, pin), () => setDone(true))}>
              {pending ? "Menyimpan…" : "Simpan PIN"}
            </button>
          </>
        )
      }
    >
      {done ? (
        <p className="banner ok">
          Kata sandi tersimpan. Sampaikan <b>{pin}</b> kepada {person?.name} secara langsung. Kata sandi ini tidak akan
          ditampilkan lagi.
        </p>
      ) : (
        <>
          <Field label="Kata sandi (min. 6 karakter)" error={errors.form}>
            <input className="pin-input" value={pin} maxLength={64} onChange={(e) => setPin(e.target.value.replace(/\s/g, ""))} />
          </Field>
          <button className="btn small" onClick={() => setPin(randomPin())} style={{ marginBottom: 14 }}>Buat PIN acak</button>
        </>
      )}
    </Dialog>
  );
}

// ── Activities ────────────────────────────────────────────────────────────

export function ActivitiesPanel({ activities, groups }: { activities: readonly ActivityRow[]; groups: readonly string[] }) {
  const [editing, setEditing] = useState<ActivityRow | "new" | null>(null);
  const [query, setQuery] = useState("");
  const del = useRunner();
  const shown = activities.filter((a) => `${a.name} ${a.code} ${a.group}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <section className="panel">
      <header>
        <h2>Daftar kegiatan</h2>
        <button className="btn small" onClick={() => setEditing("new")}>Tambah kegiatan</button>
      </header>
      <div className="body" style={{ paddingBottom: 0 }}>
        <Field label="Cari kegiatan">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nama, kode, atau kelompok" />
        </Field>
        {del.errors.form && <p className="err" role="alert" style={{ marginBottom: 10 }}>{del.errors.form}</p>}
      </div>
      <div className="scroll">
        <table className="t">
          <thead><tr><th>Kode</th><th>Kegiatan</th><th>Kelompok</th><th>Frekuensi</th><th /></tr></thead>
          <tbody>
            {shown.map((a) => (
              <tr key={a.name}>
                <td>{a.code}</td>
                <td className="clip"><b style={{ fontWeight: 600 }}>{a.name}</b><div className="sub">{a.description}</div></td>
                <td>{a.group}</td>
                <td>{a.frequency}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                    <button className="btn small" onClick={() => setEditing(a)}>Ubah</button>
                    <button
                      className="btn small danger"
                      disabled={del.pending}
                      onClick={() => { if (confirm(`Hapus kegiatan “${a.name}”?`)) del.run(() => deleteActivityAction(a.name)); }}
                    >
                      Hapus
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ActivityDialog target={editing} groups={groups} onClose={() => setEditing(null)} />
    </section>
  );
}

function ActivityDialog({ target, groups, onClose }: { target: ActivityRow | "new" | null; groups: readonly string[]; onClose: () => void }) {
  const { pending, errors, run, clear } = useRunner();
  const existing = target && target !== "new" ? target : null;
  const [seen, setSeen] = useState<unknown>(null);
  const [f, setF] = useState({ name: "", code: "", group: "", description: "", frequency: "Berkala" });
  if (target !== seen) {
    setSeen(target);
    if (target) {
      clear();
      setF({
        name: existing?.name ?? "",
        code: existing?.code ?? "",
        group: existing?.group ?? groups[0] ?? "",
        description: existing?.description ?? "",
        frequency: existing?.frequency ?? "Berkala",
      });
    }
  }
  const set = (key: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((prev) => ({ ...prev, [key]: e.target.value }));

  return (
    <Dialog
      open={target !== null}
      onClose={onClose}
      wide
      title={existing ? "Ubah kegiatan" : "Tambah kegiatan"}
      description={existing ? "Nama tidak bisa diubah karena pekerjaan lama mencatatnya dengan nama ini." : undefined}
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={pending}>Batal</button>
          <button className="btn go" disabled={pending} onClick={() => run(() => saveActivityAction({ existing: existing?.name, ...f }), onClose)}>
            {pending ? "Menyimpan…" : "Simpan"}
          </button>
        </>
      }
    >
      <Field label="Nama kegiatan (muncul di pilihan)"><input value={f.name} readOnly={!!existing} onChange={set("name")} maxLength={80} /></Field>
      <div className="two">
        <Field label="Kode" hint="Contoh K48; X07 untuk di luar rencana."><input value={f.code} onChange={set("code")} maxLength={3} /></Field>
        <Field label="Frekuensi"><input value={f.frequency} onChange={set("frequency")} /></Field>
      </div>
      <Field label="Kelompok">
        <select value={f.group} onChange={set("group")}>
          {groups.map((g) => <option key={g}>{g}</option>)}
        </select>
      </Field>
      <Field label="Uraian kegiatan (Rencana Kerja / ABK)"><textarea value={f.description} onChange={set("description")} /></Field>
      {errors.form && <p className="err" role="alert">{errors.form}</p>}
    </Dialog>
  );
}

// ── Holidays ──────────────────────────────────────────────────────────────

export function HolidaysPanel({ holidays }: { holidays: readonly HolidayRow[] }) {
  const add = useRunner();
  const del = useRunner();
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [kind, setKind] = useState("Libur nasional");

  return (
    <section className="panel">
      <header><h2>Libur nasional dan cuti bersama</h2><span className="note">Dipakai menghitung hari kerja efektif</span></header>
      <div className="body">
        <div className="row" style={{ alignItems: "flex-end" }}>
          <Field label="Tanggal"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <div className="grow"><Field label="Keterangan"><input value={name} onChange={(e) => setName(e.target.value)} /></Field></div>
          <Field label="Jenis">
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option>Libur nasional</option><option>Cuti bersama</option>
            </select>
          </Field>
          <div className="field">
            <button className="btn go" disabled={add.pending} onClick={() => add.run(() => addHolidayAction({ date, name, kind }), () => { setDate(""); setName(""); })}>
              Tambah
            </button>
          </div>
        </div>
        {(add.errors.form || del.errors.form) && <p className="err" role="alert">{add.errors.form || del.errors.form}</p>}
      </div>
      <div className="scroll">
        <table className="t">
          <thead><tr><th>Tanggal</th><th>Keterangan</th><th>Jenis</th><th /></tr></thead>
          <tbody>
            {[...holidays].sort((a, b) => a.date.localeCompare(b.date)).map((h) => (
              <tr key={h.date}>
                <td>{formatDateShort(h.date)}</td><td>{h.name}</td><td>{h.kind}</td>
                <td>
                  <button className="btn small danger" disabled={del.pending} onClick={() => { if (confirm(`Hapus libur ${formatDateShort(h.date)}?`)) del.run(() => deleteHolidayAction(h.date)); }}>
                    Hapus
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
