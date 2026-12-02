"use client";

import { useRouter } from "next/navigation";
import { useState, type InputHTMLAttributes } from "react";
import { changePinAction, loginAction } from "@/app/actions";
import { Field } from "./Dialog";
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

export function LoginForm({ names }: { names: readonly string[] }) {
  const router = useRouter();
  const { pending, errors, run } = useRunner();
  const [name, setName] = useState(names[0] ?? "");
  const [pin, setPin] = useState("");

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
      <Field label="Kata sandi" error={errors.form}>
        <PasswordInput
          autoComplete="current-password"
          maxLength={64}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\s/g, ""))}
          required
        />
      </Field>
      <button className="btn go big" style={{ width: "100%" }} disabled={pending || pin.length < 6}>
        {pending ? "Memeriksa…" : "Masuk"}
      </button>
      <p className="note" style={{ marginTop: 14 }}>
        Lupa kata sandi? Hubungi Admin Customer Service Division.
      </p>
    </form>
  );
}

export function ChangePinForm({ forced }: { forced: boolean }) {
  const router = useRouter();
  const { pending, errors, run } = useRunner();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [mismatch, setMismatch] = useState(false);
  const digits = (v: string) => v.replace(/\s/g, "").slice(0, 64);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (next !== again) { setMismatch(true); return; }
        setMismatch(false);
        run(() => changePinAction(current, next), () => router.replace("/"));
      }}
    >
      {forced && (
        <p className="banner warn" style={{ marginBottom: 16 }}>
          Kata sandi Anda diatur oleh admin. Buat kata sandi baru yang hanya Anda yang tahu sebelum melanjutkan.
        </p>
      )}
      <Field label="Kata sandi saat ini" error={errors.current}>
        <PasswordInput autoComplete="current-password" value={current} onChange={(e) => setCurrent(digits(e.target.value))} required />
      </Field>
      <Field label="Kata sandi baru (min. 6 karakter)" error={errors.next}>
        <PasswordInput autoComplete="new-password" value={next} onChange={(e) => setNext(digits(e.target.value))} required />
      </Field>
      <Field label="Ulangi kata sandi baru" error={mismatch ? "Kedua kata sandi baru tidak sama." : undefined}>
        <PasswordInput autoComplete="new-password" value={again} onChange={(e) => setAgain(digits(e.target.value))} required />
      </Field>
      {errors.form && <p className="err" role="alert">{errors.form}</p>}
      <button className="btn go big" disabled={pending || current.length < 6 || next.length < 6 || again.length < 6}>
        {pending ? "Menyimpan…" : "Simpan kata sandi baru"}
      </button>
    </form>
  );
}
