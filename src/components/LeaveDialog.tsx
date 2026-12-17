"use client";

import { useEffect, useState } from "react";
import { leaveAction } from "@/app/actions";
import { LEAVE_REASONS, type LeaveReason } from "@/domain/leave";
import { addDays } from "@/lib/time";
import { Dialog, Field } from "./Dialog";
import { useRunner } from "./use-runner";

/**
 * Menu "Tidak masuk": tandai sakit, cuti, atau izin untuk hari ini dan hari-hari sebelumnya (satu tanggal atau rentang).
 * Hari yang ditandai tidak dihitung sebagai hari kosong: acuan jam hari itu berkurang (lihat Ringkasan dan Rekap).
 */
export function LeaveDialog({ open, onClose, today }: { open: boolean; onClose: () => void; today: string }) {
  const { pending, errors, run, clear } = useRunner();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [reason, setReason] = useState<LeaveReason>("Sakit");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!open) return;
    clear();
    setFrom(today);
    setTo(today);
    setReason("Sakit");
    setNote("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const sinceYesterday = () => { setFrom(addDays(today, -1)); setTo(today); };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Tidak masuk"
      description="Tandai sakit, cuti, atau izin. Hari yang ditandai tidak dihitung sebagai hari kosong, jadi acuan jam hari itu menjadi 0. Sabtu, Minggu, dan hari libur dilewati."
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={pending}>Batal</button>
          <button
            className="btn go"
            disabled={pending}
            onClick={() => run(() => leaveAction({ from, to, reason, note }), onClose, { success: "Hari tidak masuk ditandai.", refresh: false })}
          >
            {pending ? "Menyimpan…" : "Tandai tidak masuk"}
          </button>
        </>
      }
    >
      <Field label="Alasan" error={errors.reason}>
        <div className="seg-pick" role="radiogroup" aria-label="Alasan tidak masuk">
          {LEAVE_REASONS.map((r) => (
            <label key={r}>
              <input type="radio" name="leave-reason" checked={reason === r} onChange={() => setReason(r)} />
              {r}
            </label>
          ))}
        </div>
      </Field>
      <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
        <Field label="Dari tanggal" error={errors.from}>
          <input type="date" value={from} max={today} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} />
        </Field>
        <Field label="Sampai tanggal" error={errors.to}>
          <input type="date" value={to} max={today} min={from} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>
      <p style={{ margin: "0 0 12px" }}>
        <button type="button" className="btn small" onClick={sinceYesterday} disabled={pending}>Kemarin dan hari ini</button>
      </p>
      <Field label="Catatan (opsional)" error={errors.note}>
        <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {errors.form && <p className="err" role="alert">{errors.form}</p>}
    </Dialog>
  );
}
