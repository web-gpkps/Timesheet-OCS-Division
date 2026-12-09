"use client";

import { Fragment, cloneElement, isValidElement, useEffect, useId, useRef, type ReactElement } from "react";

/** Native modal dialog: focus trap, Esc to close and inert background come from the browser. */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const id = useId();
  // Tutup lewat backdrop hanya bila tekan dan lepas sama-sama di backdrop. Menyeret pilihan teks
  // keluar kotak dialog juga menghasilkan `click` pada <dialog>, dan itu tidak boleh menutupnya.
  const pressedBackdrop = useRef(false);
  // Klik pada teks biasa di dalam dialog juga melepas fokus; itu pilihan pengguna, bukan fokus yang hilang.
  const pointerDown = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // Fokus awal ke judul, bukan kolom pertama (papan ketik ponsel akan menutupi dialog) dan
      // bukan wadah gulir. Pembaca layar membacakan nama dialog lalu isinya.
      titleRef.current?.focus({ preventScroll: true });
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="dlg"
      style={wide ? { width: "min(760px, calc(100vw - 24px))" } : undefined}
      aria-labelledby={`${id}-t`}
      aria-describedby={description ? `${id}-d` : undefined}
      onClose={onClose}
      onPointerDown={(e) => {
        pointerDown.current = true;
        pressedBackdrop.current = e.target === ref.current;
        // Dilepas di mana pun (juga di luar dialog) tetap menurunkan penanda.
        const release = () => { pointerDown.current = false; };
        window.addEventListener("pointerup", release, { once: true });
        window.addEventListener("pointercancel", release, { once: true });
      }}
      onClick={(e) => {
        if (pressedBackdrop.current && e.target === ref.current) onClose();
        pressedBackdrop.current = false;
      }}
      // Tombol yang sedang fokus lalu `disabled` (saat menyimpan) membuat fokus jatuh ke <body>.
      // Tombolnya tetap `disabled` (aria-disabled akan membuka jalan simpan ganda); fokus dikembalikan ke judul.
      onBlur={(e) => {
        if (e.relatedTarget !== null) return;
        setTimeout(() => {
          const dialog = ref.current;
          if (pointerDown.current || !dialog?.open || dialog.contains(document.activeElement)) return;
          titleRef.current?.focus({ preventScroll: true });
        }, 0);
      }}
    >
      {open && (
        <div className="inner">
          <header>
            <h2 id={`${id}-t`} ref={titleRef} tabIndex={-1}>{title}</h2>
            {description && <p id={`${id}-d`}>{description}</p>}
          </header>
          <div className="body">{children}</div>
          {footer && <footer>{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

type ControlProps = {
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
};

/**
 * Label, petunjuk, dan galat untuk satu kolom. Nama aksesibel kolom hanya teks label (bukan isi
 * `<label>` seluruhnya, yang bisa memuat tombol seperti "Lihat"); galat dan petunjuk dihubungkan
 * lewat aria-describedby. Anak harus satu elemen yang meneruskan atribut ARIA ke kontrolnya.
 */
export function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  const id = useId();
  const labelId = `${id}-l`;
  const noteId = error ? `${id}-e` : hint ? `${id}-h` : undefined;
  const control = isValidElement<ControlProps>(children) && children.type !== Fragment
    ? cloneElement(children as ReactElement<ControlProps>, {
        "aria-labelledby": children.props["aria-labelledby"] ?? labelId,
        // Id milik pemanggil dipertahankan; galat/hint ditambahkan, bukan menggantikan.
        "aria-describedby": [children.props["aria-describedby"], noteId].filter(Boolean).join(" ") || undefined,
        ...(error ? { "aria-invalid": true } : null),
      })
    : children;
  return (
    <div className={`field${error ? " bad" : ""}`}>
      <label>
        <span id={labelId}>{label}</span>
        {control}
      </label>
      {hint && !error && <span className="hint" id={`${id}-h`}>{hint}</span>}
      {error && (
        <span className="err" role="alert" id={`${id}-e`}>
          {error}
        </span>
      )}
    </div>
  );
}
