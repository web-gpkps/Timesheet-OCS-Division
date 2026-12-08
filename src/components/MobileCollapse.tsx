"use client";

import { useState, type ReactNode } from "react";

/**
 * Panel yang di HP (lebar 640px ke bawah) tersembunyi dulu dan dibuka lewat tombol Lihat / Sembunyikan.
 * Di layar lebar panelnya selalu terbuka dan tombolnya tidak ada (diatur CSS `.tl-*`), jadi tampilan web tidak berubah.
 */
export function MobileCollapse({
  title,
  note,
  label,
  id,
  children,
}: {
  title: string;
  note?: ReactNode;
  label: string;
  id: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className={`panel tl-panel${open ? "" : " tl-collapsed"}`} aria-label={label}>
      <header>
        <h2>{title}</h2>
        {note && <span className="note">{note}</span>}
        <button type="button" className="btn small ghost tl-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
          {open ? "Sembunyikan" : "Lihat"}
        </button>
      </header>
      <div id={id} className="tl-body">{children}</div>
    </section>
  );
}
