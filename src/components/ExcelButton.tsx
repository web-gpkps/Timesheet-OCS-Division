/** Tautan unduh Excel untuk Riwayat. Berkasnya dibuat di server (/riwayat/excel) dengan filter yang sedang aktif. */
export function ExcelButton({ href, disabled }: { href: string; disabled: boolean }) {
  if (disabled) {
    return (
      <button className="btn small no-print" disabled>
        Download Excel
      </button>
    );
  }
  return (
    <a className="btn small no-print" href={href} download>
      Download Excel
    </a>
  );
}
