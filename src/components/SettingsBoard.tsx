"use client";

import { useState } from "react";
import {
  type ActionResult,
  addHolidayAction,
  clearTestDataAction,
  createTestAccountAction,
  deleteActivityAction,
  deleteHolidayAction,
  resetPinAction,
  saveActivityAction,
  savePersonAction,
  setTestAccountActiveAction,
  setTestAccountPinAction,
} from "@/app/actions";
import { TEST_ACCOUNT_NAME } from "@/domain/test-account";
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

/** Wilayah gulir diberi nama; Chrome dan Firefox sudah membuatnya bisa difokus dengan papan ketik saat isinya melebihi lebar. */
const scrollProps = (label: string) => ({ className: "scroll", role: "region", "aria-label": label }) as const;

/**
 * Konfirmasi hapus dengan dialog aplikasi (bukan `confirm()` bawaan peramban). Galat dari server
 * tampil di dalam dialog yang tetap terbuka, tepat di dekat tombol yang baru ditekan.
 */
function ConfirmDelete({
  open, title, description, confirmLabel, work, success, onClose,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  work: () => Promise<ActionResult>;
  success: string;
  onClose: () => void;
}) {
  const { pending, errors, run, clear } = useRunner();
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) clear();
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={pending}>Batal</button>
          <button className="btn danger" disabled={pending} onClick={() => run(work, onClose, { success, refresh: false })}>
            {pending ? "Menghapus…" : confirmLabel}
          </button>
        </>
      }
    >
      {errors.form && <p className="err" role="alert">{errors.form}</p>}
    </Dialog>
  );
}

// ── People ────────────────────────────────────────────────────────────────

export function PeoplePanel({ people }: { people: readonly PersonRow[] }) {
  const [editing, setEditing] = useState<PersonRow | "new" | null>(null);
  const [pinFor, setPinFor] = useState<PersonRow | null>(null);

  return (
    <section className="panel">
      <header>
        <h2>Pegawai dan akses</h2>
        <button className="btn small" onClick={() => setEditing("new")}>Tambah pegawai</button>
      </header>
      <div {...scrollProps("Tabel pegawai dan akses")}>
        <table className="t cards">
          <caption className="sr-only">Pegawai dan akses</caption>
          <thead>
            <tr><th>Nama</th><th>Jabatan</th><th>Peran</th><th className="num">Jam/hari</th><th>Akun</th><th><span className="sr-only">Aksi</span></th></tr>
          </thead>
          <tbody>
            {people.map((p) => {
              return (
                <tr key={p.name}>
                  <td data-label="Nama"><b style={{ fontWeight: 600 }}>{p.name}</b></td>
                  <td data-label="Jabatan">{p.jabatan}</td>
                  <td data-label="Peran">{ROLE_OPTIONS.find((r) => r.value === p.role)?.label ?? <span className="sub">belum ada akun</span>}</td>
                  <td data-label="Jam/hari" className="num">{p.hoursPerDay}</td>
                  <td data-label="Akun">
                    {!p.role ? <span className="sub">—</span> : !p.active ? <span className="mark tertunda">Nonaktif</span> : p.hasPin ? (
                      <span className="mark selesai">Aktif</span>
                    ) : <span className="mark proses">Belum punya kata sandi</span>}
                  </td>
                  <td className="act">
                    <div className="row">
                      <button className="btn small" aria-label={`Ubah ${p.name}`} onClick={() => setEditing(p)}>Ubah</button>
                      <button
                        className="btn small"
                        aria-label={`Atur kata sandi ${p.name}`}
                        disabled={!p.role}
                        onClick={() => setPinFor(p)}
                      >
                        Atur kata sandi
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="note" style={{ padding: "4px 18px 14px" }}>
        Maksimal 8 pegawai, sesuai rumus di Database. Pegawai yang keluar dinonaktifkan, bukan dihapus,
        agar pekerjaan lamanya tetap tercatat atas namanya.
      </p>
      <PersonDialog target={editing} onClose={() => setEditing(null)} />
      <PinDialog person={pinFor} onClose={() => setPinFor(null)} />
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
      description={existing ? "Nama tidak bisa diubah karena menjadi penghubung ke pekerjaan dan rumus di Database." : "Kata sandi diatur setelah pegawai disimpan."}
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={pending}>Batal</button>
          <button
            className="btn go"
            disabled={pending}
            onClick={() =>
              run(
                () => savePersonAction({ existing: existing?.name, name, jabatan, hoursPerDay: Number(hours), role, active }),
                onClose,
                { success: existing ? `Data ${existing.name} disimpan.` : `Pegawai ${name.trim()} ditambahkan.`, refresh: false },
              )
            }
          >
            {pending ? "Menyimpan…" : "Simpan"}
          </button>
        </>
      }
    >
      <Field label="Nama lengkap" error={errors.name}>
        <input value={name} onChange={(e) => setName(e.target.value)} readOnly={!!existing} maxLength={60} />
      </Field>
      <Field label="Jabatan" hint="Harus memuat kata Head atau Analyst." error={errors.jabatan}>
        <input value={jabatan} onChange={(e) => setJabatan(e.target.value)} />
      </Field>
      <div className="two">
        <Field label="Peran di aplikasi" error={errors.role}>
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            {ROLE_OPTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </Field>
        <Field label="Jam efektif per hari" error={errors.hoursPerDay}>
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

function PinDialog({
  person, onClose, save,
}: {
  person: PersonRow | null;
  onClose: () => void;
  /** Bawaan: reset kata sandi pegawai. Akun uji memakai aksinya sendiri karena ia bukan pegawai. */
  save?: (pin: string) => Promise<ActionResult>;
}) {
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

  return (
    <Dialog
      open={person !== null}
      onClose={onClose}
      title={`Atur kata sandi ${person?.name ?? ""}`}
      description="Hanya admin yang dapat mengganti kata sandi. Kata sandi baru langsung berlaku; sampaikan kepada pemiliknya."
      footer={
        done ? (
          <button className="btn go" onClick={onClose}>Selesai</button>
        ) : (
          <>
            <button className="btn" onClick={onClose} disabled={pending}>Batal</button>
            {/* Server tetap penentu aturannya (6–64 karakter); tombol hanya menahan isian yang jelas terlalu pendek. */}
            <button
              className="btn go"
              disabled={pending || pin.length < 6}
              onClick={() => person && run(() => (save ? save(pin) : resetPinAction(person.name, pin)), () => setDone(true), { success: `Kata sandi ${person.name} disimpan.`, refresh: false })}
            >
              {pending ? "Menyimpan…" : "Simpan kata sandi"}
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
          <Field label="Kata sandi baru" hint="6–64 karakter, tanpa spasi." error={errors.form}>
            <input className="pin-input" value={pin} maxLength={64} onChange={(e) => setPin(e.target.value.replace(/\s/g, ""))} />
          </Field>
          <button className="btn small" onClick={() => setPin(randomPin())} style={{ marginBottom: 14 }}>Buat kata sandi acak</button>
        </>
      )}
    </Dialog>
  );
}

// ── Activities ────────────────────────────────────────────────────────────

export function ActivitiesPanel({ activities, groups }: { activities: readonly ActivityRow[]; groups: readonly string[] }) {
  const [editing, setEditing] = useState<ActivityRow | "new" | null>(null);
  const [deleting, setDeleting] = useState<ActivityRow | null>(null);
  const [query, setQuery] = useState("");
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
      </div>
      {shown.length === 0 ? (
        <div className="empty"><b>Tidak ada kegiatan yang cocok.</b>Ubah kata pencarian untuk melihat daftar lagi.</div>
      ) : (
        <div {...scrollProps("Tabel daftar kegiatan")}>
          <table className="t cards">
            <caption className="sr-only">Daftar kegiatan</caption>
            <thead><tr><th>Kode</th><th>Kegiatan</th><th>Kelompok</th><th>Frekuensi</th><th><span className="sr-only">Aksi</span></th></tr></thead>
            <tbody>
              {shown.map((a) => (
                <tr key={a.name}>
                  <td data-label="Kode">{a.code}</td>
                  <td data-label="Kegiatan" className="clip"><b style={{ fontWeight: 600 }}>{a.name}</b><div className="sub">{a.description}</div></td>
                  <td data-label="Kelompok">{a.group}</td>
                  <td data-label="Frekuensi">{a.frequency}</td>
                  <td className="act">
                    <div className="row">
                      <button className="btn small" aria-label={`Ubah ${a.name}`} onClick={() => setEditing(a)}>Ubah</button>
                      <button className="btn small danger" aria-label={`Hapus ${a.name}`} onClick={() => setDeleting(a)}>Hapus</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ActivityDialog target={editing} groups={groups} onClose={() => setEditing(null)} />
      <ConfirmDelete
        open={deleting !== null}
        title="Hapus kegiatan?"
        description={deleting ? `“${deleting.name}” dihapus dari daftar pilihan. Kegiatan yang masih dipakai pekerjaan atau rencana kerja tidak bisa dihapus.` : ""}
        confirmLabel="Hapus kegiatan"
        work={() => deleteActivityAction(deleting?.name ?? "")}
        success={deleting ? `Kegiatan “${deleting.name}” dihapus.` : ""}
        onClose={() => setDeleting(null)}
      />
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
          <button
            className="btn go"
            disabled={pending}
            onClick={() => run(() => saveActivityAction({ existing: existing?.name, ...f }), onClose, { success: existing ? `Kegiatan “${existing.name}” disimpan.` : `Kegiatan “${f.name.trim()}” ditambahkan.`, refresh: false })}
          >
            {pending ? "Menyimpan…" : "Simpan"}
          </button>
        </>
      }
    >
      <Field label="Nama kegiatan (muncul di pilihan)" error={errors.name}><input value={f.name} readOnly={!!existing} onChange={set("name")} maxLength={80} /></Field>
      <div className="two">
        <Field label="Kode" hint="Contoh K48; X07 untuk di luar rencana." error={errors.code}><input value={f.code} onChange={set("code")} maxLength={3} /></Field>
        <Field label="Frekuensi"><input value={f.frequency} onChange={set("frequency")} /></Field>
      </div>
      <Field label="Kelompok" error={errors.group}>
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
  const [deleting, setDeleting] = useState<HolidayRow | null>(null);
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [kind, setKind] = useState("Libur nasional");

  return (
    <section className="panel">
      <header><h2>Libur nasional dan cuti bersama</h2><span className="note">Dipakai menghitung hari kerja efektif</span></header>
      <div className="body">
        <div className="hol-form">
          <Field label="Tanggal" error={add.errors.date}><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Keterangan" error={add.errors.name}><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Jenis" error={add.errors.kind}>
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option>Libur nasional</option><option>Cuti bersama</option>
            </select>
          </Field>
          <button
            className="btn go"
            disabled={add.pending}
            onClick={() => add.run(() => addHolidayAction({ date, name, kind }), () => { setDate(""); setName(""); }, { success: `Libur ${date ? formatDateShort(date) : ""} ditambahkan.`, refresh: false })}
          >
            {add.pending ? "Menambah…" : "Tambah libur"}
          </button>
        </div>
        {add.errors.form && <p className="err" role="alert">{add.errors.form}</p>}
      </div>
      {holidays.length === 0 ? (
        <div className="empty"><b>Belum ada hari libur.</b>Tambahkan lewat form di atas.</div>
      ) : (
        <div {...scrollProps("Tabel hari libur")}>
          <table className="t cards">
            <caption className="sr-only">Libur nasional dan cuti bersama</caption>
            <thead><tr><th>Tanggal</th><th>Keterangan</th><th>Jenis</th><th><span className="sr-only">Aksi</span></th></tr></thead>
            <tbody>
              {[...holidays].sort((a, b) => a.date.localeCompare(b.date)).map((h) => (
                <tr key={h.date}>
                  <td data-label="Tanggal">{formatDateShort(h.date)}</td>
                  <td data-label="Keterangan">{h.name}</td>
                  <td data-label="Jenis">{h.kind}</td>
                  <td className="act">
                    <div className="row">
                      <button className="btn small danger" aria-label={`Hapus libur ${h.name}, ${formatDateShort(h.date)}`} onClick={() => setDeleting(h)}>Hapus</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmDelete
        open={deleting !== null}
        title="Hapus hari libur?"
        description={deleting ? `${deleting.name}, ${formatDateShort(deleting.date)}. Hari kerja bulan itu dihitung ulang tanpa libur ini.` : ""}
        confirmLabel="Hapus libur"
        work={() => deleteHolidayAction(deleting?.date ?? "")}
        success={deleting ? `Libur ${formatDateShort(deleting.date)} dihapus.` : ""}
        onClose={() => setDeleting(null)}
      />
    </section>
  );
}

// ── Akun uji ──────────────────────────────────────────────────────────────

/**
 * Akun uji untuk menjelajahi fitur. Ia bukan pegawai: tidak ada di daftar Pegawai, tidak ikut hitungan, laporan, ABK, atau ekspor,
 * dan datanya hanya terlihat oleh akun ini sendiri dan Admin Analyst (di Riwayat, pilih nama Admin Testing, serta di Log aktivitas).
 */
export function TestAccountPanel({
  status, entryCount,
}: {
  status: { active: boolean; hasPin: boolean } | null;
  entryCount: number;
}) {
  const { pending, errors, run } = useRunner();
  const [pinOpen, setPinOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const testPerson: PersonRow | null = status
    ? { name: TEST_ACCOUNT_NAME, jabatan: "Admin Testing", hoursPerDay: 6, role: "analyst", active: status.active, hasPin: status.hasPin, mustChangePin: false }
    : null;

  return (
    <section className="panel">
      <header>
        <h2>Akun uji</h2>
        {!status && (
          <button className="btn small go" disabled={pending} onClick={() => run(() => createTestAccountAction(), undefined, { success: "Akun uji dibuat. Atur kata sandinya.", refresh: false })}>
            {pending ? "Membuat…" : "Buat akun uji"}
          </button>
        )}
      </header>
      <div style={{ padding: "4px 18px 14px" }}>
        <p className="note">
          Akun <b>{TEST_ACCOUNT_NAME}</b> dipakai untuk menjelajahi fitur. Ia tidak termasuk pegawai: pekerjaannya tidak masuk hitungan, ABK,
          Rekap, laporan, maupun ekspor, dan tidak terlihat oleh siapa pun selain akun ini dan Admin Analyst. Akun ini bisa melihat seluruh
          tim, tetapi hanya bisa mengubah datanya sendiri. Namanya tampil di daftar nama halaman Masuk.
        </p>
        {errors.form && <p className="err" role="alert">{errors.form}</p>}
        {!status ? (
          <p className="note">Akun uji belum dibuat.</p>
        ) : (
          <>
            <p>
              Status:{" "}
              {!status.active ? <span className="mark tertunda">Nonaktif</span> : status.hasPin ? <span className="mark selesai">Aktif</span> : <span className="mark proses">Belum punya kata sandi</span>}
              {" · "}{entryCount} pekerjaan uji tersimpan.
            </p>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <button className="btn small" onClick={() => setPinOpen(true)}>Atur kata sandi</button>
              <button
                className="btn small"
                disabled={pending}
                onClick={() => run(() => setTestAccountActiveAction(!status.active), undefined, { success: status.active ? "Akun uji dinonaktifkan." : "Akun uji diaktifkan.", refresh: false })}
              >
                {status.active ? "Nonaktifkan" : "Aktifkan"}
              </button>
              <button className="btn small danger" disabled={entryCount === 0} onClick={() => setClearOpen(true)}>Hapus data uji</button>
            </div>
          </>
        )}
      </div>
      <PinDialog person={pinOpen ? testPerson : null} onClose={() => setPinOpen(false)} save={setTestAccountPinAction} />
      <ConfirmDelete
        open={clearOpen}
        title="Hapus data uji?"
        description="Semua pekerjaan dan rencana milik akun uji dihapus permanen. Data pegawai asli tidak disentuh."
        confirmLabel="Hapus data uji"
        work={() => clearTestDataAction()}
        success="Data uji dihapus."
        onClose={() => setClearOpen(false)}
      />
    </section>
  );
}
