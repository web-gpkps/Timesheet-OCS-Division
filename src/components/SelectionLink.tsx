"use client";

import { useEffect, useState, type RefObject } from "react";

/**
 * Akun multi task: garis putus-putus menyala yang menghubungkan kartu rencana yang dipilih (kanan) dengan panel Sedang dikerjakan
 * (kiri): dari sisi kiri kartu ke pembatas tengah, turun sepanjang pembatas, lalu masuk ke panel kiri dengan anak panah.
 * Hanya gambar di browser (SVG + CSS); tidak ada permintaan ke server. Hilang di tampilan satu kolom atau bila kartunya tergulir keluar.
 */
export function SelectionLink({ boardRef, watch }: { boardRef: RefObject<HTMLDivElement | null>; watch: string }) {
  const [shape, setShape] = useState<{ d: string; w: number; h: number } | null>(null);

  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const calc = () => {
      const card = board.querySelector<HTMLElement>(".plan-scroll li.pick.sel");
      const scroller = board.querySelector<HTMLElement>(".plan-scroll");
      const planDeck = board.querySelector<HTMLElement>(".deck.plan-only");
      const live = board.querySelector<HTMLElement>(".deck.live, .deck.start-pick");
      if (!card || !scroller || !planDeck || !live) return setShape((s) => (s === null ? s : null));
      const b = board.getBoundingClientRect();
      const c = card.getBoundingClientRect();
      const s = scroller.getBoundingClientRect();
      const p = planDeck.getBoundingClientRect();
      const l = live.getBoundingClientRect();
      // Satu kolom (HP/layar sempit) atau kartu tergulir keluar dari daftar: tanpa garis.
      if (p.left - l.left < 120 || c.bottom < s.top + 6 || c.top > s.bottom - 6) return setShape((x) => (x === null ? x : null));
      const r = 10;
      const x1 = Math.round(c.left - b.left);
      const y1 = Math.round(Math.min(Math.max(c.top + c.height / 2, s.top + 14), s.bottom - 14) - b.top);
      const x2 = Math.round(p.left - b.left);
      // Ujung garis: sisi kanan tombol terakhir (Tunda) di baris tombol panel kiri; tanpa tombol, di dasar panel.
      const acts = live.querySelector<HTMLElement>(".live-acts");
      const lastBtn = (acts?.querySelector(".go") ?? acts?.lastElementChild) as HTMLElement | null | undefined;
      const ar = lastBtn?.getBoundingClientRect();
      const ye = Math.round(ar ? ar.top + ar.height / 2 - b.top : b.height - 26);
      const xe = Math.round(ar ? ar.right - b.left + 12 : x2 - 110);
      const dir = ye >= y1 ? 1 : -1;
      const d =
        Math.abs(ye - y1) > r * 2
          ? `M ${x1} ${y1} H ${x2 + r} Q ${x2} ${y1} ${x2} ${y1 + dir * r} V ${ye - dir * r} Q ${x2} ${ye} ${x2 - r} ${ye} H ${xe}`
          : `M ${x1} ${y1} H ${x2} V ${ye} H ${xe}`;
      const w = Math.round(b.width);
      const h = Math.round(b.height);
      setShape((prev) => (prev && prev.d === d && prev.w === w && prev.h === h ? prev : { d, w, h }));
    };
    calc();
    const scroller = board.querySelector(".plan-scroll");
    const ro = new ResizeObserver(calc);
    ro.observe(board);
    scroller?.addEventListener("scroll", calc, { passive: true });
    window.addEventListener("resize", calc);
    const mo = new MutationObserver(calc);
    mo.observe(board, { subtree: true, attributes: true, attributeFilter: ["class"], childList: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
      scroller?.removeEventListener("scroll", calc);
      window.removeEventListener("resize", calc);
    };
  }, [boardRef, watch]);

  if (!shape) return null;
  return (
    <svg className="sel-link no-print no-present" width={shape.w} height={shape.h} viewBox={`0 0 ${shape.w} ${shape.h}`} aria-hidden focusable="false">
      <defs>
        <marker id="sel-link-head" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--lime)" />
        </marker>
      </defs>
      <path className="run" d={shape.d} markerEnd="url(#sel-link-head)" />
    </svg>
  );
}
