"use client";

export interface ActivityOption {
  name: string;
  group: string;
  code: string;
}

/** The activity list, grouped as the workbook groups it (daily work first, ad hoc last). */
export function ActivitySelect({
  value,
  onChange,
  options,
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  options: readonly ActivityOption[];
  id?: string;
}) {
  const groups = new Map<string, ActivityOption[]>();
  for (const option of options) {
    const list = groups.get(option.group) ?? [];
    list.push(option);
    groups.set(option.group, list);
  }
  // "1." … "9." in order; "0. Tidak bekerja" (leave) last.
  const rank = (g: string) => (g.startsWith("0") ? 10 : Number.parseInt(g, 10) || 99);
  const ordered = [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b));
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Pilih kegiatan…</option>
      {ordered.map(([group, items]) => (
        <optgroup key={group} label={group}>
          {items.map((item) => (
            <option key={item.name} value={item.name}>
              {item.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
