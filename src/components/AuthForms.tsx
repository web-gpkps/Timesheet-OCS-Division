"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type InputHTMLAttributes } from "react";
import { loginAction } from "@/app/actions";
import { Dialog, Field } from "./Dialog";
import { useRunner } from "./use-runner";

/** Kolom kata sandi dengan tombol lihat/sembunyikan. */
function PasswordInput({ autoComplete, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className">) {
  const [shown, setShown] = useState(false);
  return (
    <span className="pw">
      <input {...rest} className="pin-input" type={shown ? "text" : "password"} autoComplete={autoComplete} />
      <button type="button" className="pw-toggle" onClick={() => setShown((v) => !v)} aria-pressed={shown}>
        {shown ? "Sembunyikan" : "Lihat"}
      </button>
    </span>
  );
}

/** 75 detik menjadi "1:15". */
const mmss = (secs: number): string => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;

export function LoginForm({ names }: { names: readonly string[] }) {
  const router = useRouter();
  const { pending, errors, run, clear } = useRunner();
  const [name, setName] = useState(names[0] ?? "");
  const [pin, setPin] = useState("");
  // Akun dikunci sementara: server mengirim sisa detik (`kunci`); hitung mundur memakai jam peramban sendiri supaya tidak terpengaruh selisih jam.
  const [lockEnd, setLockEnd] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [popup, setPopup] = useState(false);

  useEffect(() => {
    if (!errors.kunci) return;
    setLockEnd(Date.now() + Number(errors.kunci) * 1000);
    setNow(Date.now());
    setPopup(true);
  }, [errors]);

  useEffect(() => {
    if (lockEnd === null) return;
    const tick = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= lockEnd) {
        setLockEnd(null);
        setPopup(false);
        clear();
      }
    }, 250);
    return () => clearInterval(tick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockEnd]);

  const left = lockEnd === null ? 0 : Math.max(0, Math.ceil((lockEnd - now) / 1000));
  const locked = lockEnd !== null && left > 0;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => loginAction(name, pin), () => router.replace("/"));
      }}
    >
      <h2>Masuk</h2>
      <Field label="Nama">
        <select value={name} onChange={(e) => setName(e.target.value)} required>
          {names.map((n) => <option key={n}>{n}</option>)}
        </select>
      </Field>
      <Field label="Kata sandi" error={locked ? undefined : errors.form}>
        <PasswordInput
          autoComplete="current-password"
          maxLength={64}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\s/g, ""))}
          required
        />
      </Field>
      <button className="btn go big" style={{ width: "100%" }} disabled={pending || pin.length < 6 || locked}>
        {pending ? "Memeriksa…" : locked ? `Coba lagi dalam ${mmss(left)}` : "Masuk"}
      </button>
      <Dialog
        open={popup && locked}
        onClose={() => setPopup(false)}
        title="Akun dikunci sementara"
        description="Terlalu banyak kata sandi salah. Demi keamanan, tunggu sebentar sebelum mencoba lagi."
        footer={<button type="button" className="btn" onClick={() => setPopup(false)}>Tutup</button>}
      >
        <p className="lock-count" role="timer" aria-live="off" aria-label="Sisa waktu penguncian">{mmss(left)}</p>
        <p className="note" role="status">Anda bisa mencoba lagi dalam {left} detik.</p>
      </Dialog>
      <p className="note" style={{ marginTop: 14 }}>
        Lupa kata sandi? Hubungi Admin Customer Service Division.
      </p>
    </form>
  );
}
