import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { leaveWorkdays, validateLeave } from "../../src/domain/leave";

const today = "2026-12-16"; // Rabu

describe("validateLeave", () => {
  it("menerima kemarin sampai hari ini dengan alasan Sakit", () => {
    const r = validateLeave({ from: "2026-12-15", to: "2026-12-16", reason: "Sakit" }, today);
    assert.equal(r.ok, true);
  });
  it("tanggal akhir kosong berarti satu hari", () => {
    const r = validateLeave({ from: "2026-12-16", reason: "Izin" }, today);
    assert.ok(r.ok && r.value.to === "2026-12-16");
  });
  it("menolak masa depan, rentang terbalik, terlalu panjang, dan alasan di luar daftar", () => {
    assert.equal(validateLeave({ from: "2026-12-16", to: "2026-12-17", reason: "Sakit" }, today).ok, false);
    assert.equal(validateLeave({ from: "2026-12-16", to: "2026-12-15", reason: "Sakit" }, today).ok, false);
    assert.equal(validateLeave({ from: "2026-10-01", to: "2026-12-16", reason: "Sakit" }, today).ok, false);
    assert.equal(validateLeave({ from: "2026-12-15", reason: "Malas" }, today).ok, false);
    assert.equal(validateLeave(null, today).ok, false);
  });
});

describe("leaveWorkdays", () => {
  it("melewati Sabtu, Minggu, libur, dan hari yang sudah ditandai", () => {
    // Kamis 10 Des sampai Selasa 15 Des: Kamis, Jumat, (Sabtu, Minggu), Senin, Selasa
    const days = leaveWorkdays("2026-12-10", "2026-12-15", new Set(["2026-12-11"]), new Set(["2026-12-15"]));
    assert.deepEqual(days, ["2026-12-10", "2026-12-14"]);
  });
});
