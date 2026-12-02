"use client";

export function PrintButton() {
  return (
    <button className="btn small no-print" onClick={() => window.print()}>
      Cetak atau simpan PDF
    </button>
  );
}
