"use client";

import { useEffect, useId, useRef, useState } from "react";

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"));
const ROW_H = 32;
const COL_H = ROW_H * 6 + 8;
const PANEL_H = COL_H + 40;
const PANEL_W = 188;

/** "1530" → "15:30", "153" → "15:3", "15" → "15". Hanya angka, maksimal 4. */
function mask(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
}

/** Jam yang sedang dipilih/dicari dari teks (hanya bila 2 angka dan valid, atau awalan yang cocok). */
function parts(text: string): { h: string; m: string } {
  const [h = "", m = ""] = text.split(":");
  return { h, m };
}

/**
 * Isian jam format 24 jam, tanpa AM/PM di semua browser dan bahasa perangkat.
 * Satu kotak: diklik membuka panel dengan dua daftar gulir berdampingan, Jam (00-23) dan Menit (00-59).
 * Bisa juga langsung diketik (mis. 1530 menjadi 15:30); daftar ikut bergulir ke angka yang diketik.
 * Nilai berupa teks "HH:mm", atau "" bila kosong. Isian yang belum lengkap diteruskan apa adanya
 * (mis. "15:"), sehingga validasi server menolaknya dengan pesan jelas, tidak diam-diam dianggap kosong.
 */
export function TimeField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const hourCol = useRef<HTMLDivElement>(null);
  const minuteCol = useRef<HTMLDivElement>(null);
  const panelId = useId();

  // Nilai dari luar (dialog dibuka untuk entri lain) menimpa isian lokal.
  useEffect(() => setText(value), [value]);

  const { h, m } = parts(text);
  const hourOk = /^\d{2}$/.test(h) && Number(h) <= 23;
  const minuteOk = /^\d{2}$/.test(m) && Number(m) <= 59;
  // Baris yang disorot/digulir: yang dipilih bila lengkap, jika tidak awalan pertama yang cocok dengan yang diketik.
  const hourTarget = hourOk ? h : h ? HOURS.find((x) => x.startsWith(h)) ?? "" : "08";
  const minuteTarget = minuteOk ? m : m ? MINUTES.find((x) => x.startsWith(m)) ?? "" : "00";

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onScroll = (e: Event) => {
      const t = e.target as Node;
      if (!hourCol.current?.contains(t) && !minuteCol.current?.contains(t)) setOpen(false);
    };
    const close = () => setOpen(false);
    document.addEventListener("pointerdown", away);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  // Gulir tiap daftar agar baris sasarannya berada di tengah.
  useEffect(() => {
    if (!open) return;
    const center = (el: HTMLDivElement | null, index: number) => {
      if (el && index >= 0) el.scrollTop = Math.max(0, index * ROW_H + 4 - el.clientHeight / 2 + ROW_H / 2);
    };
    center(hourCol.current, HOURS.indexOf(hourTarget));
    center(minuteCol.current, MINUTES.indexOf(minuteTarget));
  }, [open, hourTarget, minuteTarget]);

  function show() {
    const r = input.current?.getBoundingClientRect();
    if (r) {
      const below = r.bottom + 4 + PANEL_H <= window.innerHeight;
      setPos({
        top: below ? r.bottom + 4 : Math.max(8, r.top - 4 - PANEL_H),
        left: Math.max(8, Math.min(r.left, window.innerWidth - PANEL_W - 8)),
      });
    }
    setOpen(true);
  }

  function commit(next: string) {
    setText(next);
    onChange(next);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "ArrowDown" && !open) {
      e.preventDefault();
      show();
    }
  }

  function onBlur() {
    // "9" yang ditinggalkan di kolom jam, atau "15:3", dirapikan bila bisa; selebihnya dibiarkan agar server memberi pesan.
    const t = parts(text);
    if (/^\d$/.test(t.h) && !text.includes(":")) commit(`0${t.h}:00`);
    else if (/^\d{2}:\d$/.test(text)) commit(`${t.h}:0${t.m}`);
    else if (/^\d{2}$/.test(text)) commit(`${text}:00`);
  }

  return (
    <div className="time24" ref={box}>
      <input
        ref={input}
        inputMode="numeric"
        autoComplete="off"
        placeholder="--:--"
        maxLength={5}
        role="combobox"
        aria-label="Jam, format 24 jam HH:MM"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        value={text}
        onFocus={show}
        onClick={() => !open && show()}
        onChange={(e) => commit(mask(e.target.value))}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      />
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Pilih jam dan menit"
          className="time24-pop"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => e.preventDefault()}
          style={{ top: pos.top, left: pos.left, width: PANEL_W }}
        >
          <div className="time24-cols">
            <div>
              <div className="time24-title">Jam</div>
              <div className="time24-col" ref={hourCol} role="listbox" aria-label="Jam" style={{ height: COL_H }}>
                {HOURS.map((x) => (
                  <button
                    key={x}
                    type="button"
                    role="option"
                    aria-selected={hourOk && h === x}
                    className={hourOk && h === x ? "on" : x === hourTarget && h ? "act" : undefined}
                    onClick={() => commit(`${x}:${minuteOk ? m : "00"}`)}
                  >
                    {x}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="time24-title">Menit</div>
              <div className="time24-col" ref={minuteCol} role="listbox" aria-label="Menit" style={{ height: COL_H }}>
                {MINUTES.map((x) => (
                  <button
                    key={x}
                    type="button"
                    role="option"
                    aria-selected={minuteOk && m === x}
                    className={minuteOk && m === x ? "on" : x === minuteTarget && m ? "act" : undefined}
                    onClick={() => {
                      commit(`${hourOk ? h : "00"}:${x}`);
                      setOpen(false);
                    }}
                  >
                    {x}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
