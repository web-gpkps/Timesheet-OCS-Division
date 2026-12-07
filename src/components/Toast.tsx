"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

const SHOW_MS = 5000;

type Show = (message: string) => void;

// Di luar ToastHost (mis. test) memanggil toast tidak berbuat apa-apa, bukan galat.
const ToastContext = createContext<Show>(() => {});

/** Menampilkan pesan singkat. Pesan ikut dibacakan pembaca layar lewat wilayah `role="status"`. */
export function useToast(): Show {
  return useContext(ToastContext);
}

/**
 * Dipasang sekali di layout akar supaya pesan tetap tampil ketika `onOk` berpindah halaman.
 * Wilayah status dirender kosong sejak awal: pembaca layar baru mengumumkan isi yang berubah
 * pada wilayah yang sudah ada, bukan yang baru muncul bersama isinya.
 */
export function ToastHost({ children }: { children: React.ReactNode }) {
  const [shown, setShown] = useState<{ id: number; message: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const counter = useRef(0);

  const show = useCallback<Show>((message) => {
    clearTimeout(timer.current);
    counter.current += 1;
    setShown({ id: counter.current, message });
    timer.current = setTimeout(() => setShown(null), SHOW_MS);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {/* `key` baru tiap pesan: pesan yang sama dua kali berturut-turut tetap diumumkan ulang. */}
      <div className="toast" role="status">
        {shown && <span key={shown.id}>{shown.message}</span>}
      </div>
    </ToastContext.Provider>
  );
}
