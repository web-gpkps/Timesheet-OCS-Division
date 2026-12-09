"use client";

import { useEffect, useId, useRef, useState } from "react";

function sizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Kotak pilih file: diklik membuka jendela pilih file, bisa menerima file yang diseret ke dalamnya, dan
 * (lewat tempelan Ctrl+V yang ditangani induknya) file yang disalin. Bila foto, tampil pratinjau kecil.
 * Nilai `file` dikendalikan induk; kotak ini hanya melapor lewat `onFile`.
 */
export function FileDrop({
  label,
  accept,
  file,
  onFile,
  disabled,
  photo,
  compact = false,
}: {
  label: string;
  accept: string;
  file: File | null;
  onFile: (file: File | null) => void;
  disabled?: boolean;
  photo?: boolean;
  /** Tampilan ringkas satu baris kecil (untuk form yang sudah padat, mis. Update progress). */
  compact?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const labelId = useId();
  const [over, setOver] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  // Pratinjau foto dibuat dari file lokal dan dilepas lagi saat file berganti.
  useEffect(() => {
    if (!file || !photo || !file.type.startsWith("image/")) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file, photo]);

  // Setelah file dikosongkan, pilihan yang sama (file yang persis sama) harus bisa dipilih ulang.
  useEffect(() => {
    if (!file && input.current) input.current.value = "";
  }, [file]);

  const choose = () => !disabled && input.current?.click();

  return (
    <div className={compact ? "field filedrop-compact" : "field"}>
      <span id={labelId} className={compact ? "sr-only" : "filedrop-label"}>{label}</span>
      <input
        ref={input}
        type="file"
        accept={accept}
        hidden
        tabIndex={-1}
        aria-labelledby={labelId}
        onChange={(e) => onFile(e.target.files?.[0] ?? null)}
      />
      {file ? (
        <div className="filedrop has-file">
          {preview ? <img src={preview} alt="" className="filedrop-thumb" onError={() => setPreview(null)} /> : <span className="filedrop-ico" aria-hidden="true">{photo ? "🖼" : "📄"}</span>}
          <span className="filedrop-name">
            <b>{file.name}</b>
            <span>{sizeLabel(file.size)}</span>
          </span>
          <button type="button" className="btn small" disabled={disabled} onClick={choose}>Ganti</button>
          <button type="button" className="btn small" disabled={disabled} onClick={() => onFile(null)}>Hapus</button>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-labelledby={labelId}
          aria-disabled={disabled}
          className={`filedrop${over ? " over" : ""}`}
          onClick={choose}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              choose();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped && !disabled) onFile(dropped);
          }}
        >
          <span className="filedrop-ico" aria-hidden="true">⇪</span>
          <span className="filedrop-text">
            <b>{over ? "Drop File Here" : compact ? "Evidence (opsional)" : "Copy File Here / Klik Upload File"}</b>
            {compact && !over && <span>klik, seret, atau Ctrl+V</span>}
          </span>
        </div>
      )}
    </div>
  );
}
