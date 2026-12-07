import type { GroupRow } from "@/domain/report";

const h = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("id-ID");

export interface GroupScale {
  /** Ujung kanan sumbu, dalam jam (kelipatan bulat dari `step`). */
  top: number;
  step: number;
  ticks: number[];
}

/**
 * Skala bersama untuk semua batang, dengan angka bulat yang mudah dibaca (kelipatan 1, 2, 2,5, 5 atau 10)
 * dan sekitar lima ruas: nilai terbesar antara total jam dan standar ABK dibulatkan ke atas.
 */
export function groupScale(rows: readonly GroupRow[]): GroupScale {
  const max = Math.max(0, ...rows.map((g) => Math.max(g.total, g.abk ?? 0)));
  if (max <= 0) return { top: 4, step: 1, ticks: [0, 1, 2, 3, 4] };
  const raw = max / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const n = Math.max(1, Math.ceil(max / step - 1e-9));
  return { top: n * step, step, ticks: Array.from({ length: n + 1 }, (_, i) => Math.round(i * step * 100) / 100) };
}

/** Sumbu jam di bawah kolom batang: angka bulat per ruas, ujung kanan diberi satuan "jam". */
export function GroupAxis({ scale }: { scale: GroupScale }) {
  return (
    <div className="gaxis" aria-hidden>
      {scale.ticks.map((t, i) => (
        <span key={t} style={{ left: `${(t / scale.top) * 100}%` }}>
          {h(t)}
          {i === scale.ticks.length - 1 ? " jam" : ""}
        </span>
      ))}
    </div>
  );
}

/** Keterangan warna grafik, sama dengan grafik "Jam per kelompok kegiatan" di Google Sheet. */
export function GroupChartLegend() {
  return (
    <p className="glegend" aria-hidden>
      <span><i className="sw head" />Head</span>
      <span><i className="sw analyst" />Analyst</span>
      <span><i className="sw abk" />Target ABK</span>
    </p>
  );
}

/**
 * Batang mendatar bertumpuk untuk satu kelompok: jam Div. Head (merah) lalu Analyst (biru),
 * garis kuning = Standar ABK Analyst. Ditaruh di kolom terakhir tabel supaya selalu sejajar dengan barisnya.
 * Murni HTML dan CSS: ikut membesar di mode presentasi dan ikut tercetak. Angkanya sudah ada di kolom tabel.
 */
export function GroupBar({ row: g, scale }: { row: GroupRow; scale: GroupScale }) {
  const pct = (n: number): number => Math.min(100, (n / scale.top) * 100);
  return (
    <span
      className="gtrack"
      style={{ "--n": scale.ticks.length - 1 } as React.CSSProperties}
      role="img"
      aria-label={`Div. Head ${h(g.head)} jam, Analyst ${h(g.analyst)} jam${g.abk !== null ? `, standar ABK ${h(g.abk)} jam` : ""}`}
      title={`Div. Head ${h(g.head)} jam, Analyst ${h(g.analyst)} jam${g.abk !== null ? `, standar ABK ${h(g.abk)} jam` : ""}`}
    >
      <i className="gs head" style={{ width: `${pct(g.head)}%` }} />
      <i className="gs analyst" style={{ width: `${pct(g.analyst)}%` }} />
      {g.abk !== null && g.abk > 0 && <b className="gabk" style={{ left: `${pct(g.abk)}%` }} />}
    </span>
  );
}
