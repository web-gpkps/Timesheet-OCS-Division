"use client";

import { useId, useMemo, useState, type ComponentProps } from "react";

export interface ActivityOption {
  name: string;
  group: string;
  code: string;
}

export interface PlanOption {
  id: string;
  /** Judul rencana (uraian yang diketik). */
  title: string;
  activity: string;
}

const PLAN_GROUP = "Rencana Kerja Diluar Agenda";

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

/**
 * Daftar kegiatan yang bisa dipilih lewat klik ATAU diketik (cari nama, kode, atau kelompok).
 * Dikelompokkan seperti workbook (kerja harian dulu, di luar rencana terakhir). Nilai hanya berubah
 * saat satu kegiatan dipilih, jadi nama yang tersimpan selalu persis nama di tab Kegiatan.
 */
export function ActivitySelect({
  value,
  onChange,
  options,
  plans,
  onPickPlan,
  onAddCustom,
  display,
  ...rest
}: {
  value: string;
  onChange: (value: string) => void;
  options: readonly ActivityOption[];
  /** Rencana kerja di luar agenda yang belum dimulai; tampil sebagai kelompok pertama. */
  plans?: readonly PlanOption[];
  onPickPlan?: (plan: PlanOption) => void;
  /** Judul yang diketik sendiri (tidak ada di daftar); muncul sebagai baris "Tambah" di dasar menu. */
  onAddCustom?: (title: string) => void;
  /** Teks yang ditampilkan di kolom bila berbeda dari `value` (mis. judul rencana buatan sendiri). */
  display?: string;
} & Omit<ComponentProps<"input">, "value" | "onChange" | "children" | "role" | "type">) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const groups = useMemo(() => {
    const map = new Map<string, ActivityOption[]>();
    for (const option of options) {
      const list = map.get(option.group) ?? [];
      list.push(option);
      map.set(option.group, list);
    }
    // "1." … "9." in order; "0. Tidak bekerja" (leave) last.
    const rank = (g: string) => (g.startsWith("0") ? 10 : Number.parseInt(g, 10) || 99);
    return [...map.entries()].sort(([a], [b]) => rank(a) - rank(b));
  }, [options]);

  const words = norm(query).split(/\s+/).filter(Boolean);
  const filtered = groups
    .map(([group, items]) => [
      group,
      items.filter((o) => {
        const hay = norm(`${o.name} ${o.code} ${o.group}`);
        return words.every((w) => hay.includes(w));
      }),
    ] as const)
    .filter(([, items]) => items.length > 0);
  const filteredPlans = (plans ?? []).filter((p) => {
    const hay = norm(`${p.title} ${p.activity} rencana`);
    return words.every((w) => hay.includes(w));
  });
  // Rencana dulu, lalu kegiatan; satu indeks untuk panah/Enter.
  type Entry = { plan: PlanOption } | { option: ActivityOption } | { custom: string };
  const typed = query.trim();
  const canAdd = Boolean(onAddCustom) && typed.length >= 2;
  const flat: Entry[] = [
    ...filteredPlans.map((plan) => ({ plan })),
    ...filtered.flatMap(([, items]) => items.map((option) => ({ option }))),
    ...(canAdd ? [{ custom: typed }] : []),
  ];

  function pickEntry(entry: Entry) {
    if ("plan" in entry) onPickPlan?.(entry.plan);
    else if ("custom" in entry) onAddCustom?.(entry.custom);
    else onChange(entry.option.name);
    setOpen(false);
    setQuery("");
  }

  function move(delta: number) {
    if (flat.length === 0) return;
    const next = (active + delta + flat.length) % flat.length;
    setActive(next);
    document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
  }

  let index = -1;
  return (
    <div className="combo">
      <input
        {...rest}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${listId}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && flat.length > 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={open ? query : (display ?? value)}
        placeholder={display || value || "Pilih kegiatan… (ketik untuk mencari)"}
        onFocus={() => {
          setQuery("");
          setActive(Math.max(0, flat.findIndex((e) => "option" in e && e.option.name === value)));
          setOpen(true);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            if (!open) setOpen(true);
            else move(1);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            move(-1);
          } else if (e.key === "Enter") {
            if (open) {
              e.preventDefault();
              const choice = flat[active];
              if (choice) pickEntry(choice);
            }
          } else if (e.key === "Escape") {
            if (open) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
              setQuery("");
            }
          }
        }}
      />
      {open && (
        <ul className="combo-list" id={`${listId}-list`} role="listbox">
          {flat.length === 0 && <li className="combo-empty">Tidak ada kegiatan yang cocok.</li>}
          {onAddCustom && !canAdd && (
            <li className="combo-empty" role="presentation">Tidak ada di daftar? Ketik judulnya, lalu pilih “Tambah”.</li>
          )}
          {filteredPlans.length > 0 && (
            <li role="presentation" className="combo-group">
              <span className="grp">{PLAN_GROUP}</span>
              <ul role="presentation">
                {filteredPlans.map((plan, n) => (
                  <li
                    key={plan.id}
                    id={`${listId}-${n}`}
                    role="option"
                    aria-selected={false}
                    className={n === active ? "on" : ""}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseMove={() => setActive(n)}
                    onClick={(e) => {
                      e.preventDefault();
                      pickEntry({ plan });
                    }}
                  >
                    {plan.title}
                    <small style={{ display: "block", opacity: 0.7, fontSize: 12 }}>{plan.activity}</small>
                  </li>
                ))}
              </ul>
            </li>
          )}
          {filtered.map(([group, items]) => (
            <li key={group} role="presentation" className="combo-group">
              <span className="grp">{group}</span>
              <ul role="presentation">
                {items.map((item) => {
                  index += 1;
                  const i = index + filteredPlans.length;
                  return (
                    <li
                      key={item.name}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={item.name === value}
                      className={`${i === active ? "on" : ""}${item.name === value ? " chosen" : ""}`}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseMove={() => setActive(i)}
                      // Mencegah <label> pembungkus menganggap klik ini sebagai klik pada kolom isian.
                      onClick={(e) => {
                        e.preventDefault();
                        pickEntry({ option: item });
                      }}
                    >
                      {item.name}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
          {canAdd && (
            <li
              id={`${listId}-${flat.length - 1}`}
              role="option"
              aria-selected={false}
              className={`combo-add${active === flat.length - 1 ? " on" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => setActive(flat.length - 1)}
              onClick={(e) => {
                e.preventDefault();
                pickEntry({ custom: typed });
              }}
            >
              <b>+ Tambah rencana di luar agenda</b>
              <span>“{typed}”</span>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
