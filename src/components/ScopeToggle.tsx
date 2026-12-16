"use client";

export type Scope = "mine" | "all";

/** Pilihan cakupan "Milik saya / Seluruh tim", dipakai bersama oleh Agenda kerja dan Pekerjaan hari ini (satu pilihan untuk keduanya). */
export function ScopeToggle({ scope, onChange, label, quiet = false }: { scope: Scope; onChange: (s: Scope) => void; label: string; quiet?: boolean }) {
  return (
    <div className={quiet ? "seg-pick quiet" : "seg-pick"} style={quiet ? undefined : { maxWidth: 260 }} role="group" aria-label={label}>
      <button type="button" className={`btn small${scope === "mine" ? " go" : ""}`} aria-pressed={scope === "mine"} onClick={() => onChange("mine")}>
        Milik saya
      </button>
      <button type="button" className={`btn small${scope === "all" ? " go" : ""}`} aria-pressed={scope === "all"} onClick={() => onChange("all")}>
        Seluruh tim
      </button>
    </div>
  );
}
