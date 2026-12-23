import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { remarkLines, sessionRemarks, toMergedRow } from "../../src/domain/to-row";
import type { EntryView } from "../../src/domain/types";

const view = (over: Partial<EntryView>): EntryView =>
  ({
    id: "x", date: "2026-12-14", name: "Melisa", activity: "Build", description: "Tugas A",
    startSecs: 8 * 3600, endSecs: 9 * 3600, hours: 1, realHours: 1, status: "Selesai", links: [], note: "",
    group: "", kind: "", running: false, source: "timer", correctionReason: "", updatedAt: "", progress: [],
    ...over,
  }) as unknown as EntryView;

const fmt = (h: number) => `${h} j`;

describe("toMergedRow: progress dan bukti ikut semua sesi", () => {
  it("progress dan link dari sesi yang ditunda tetap tampil di baris sesi terakhir, dengan pemiliknya", () => {
    const first = view({
      id: "a", status: "Tertunda",
      links: ["https://drive.google.com/file/d/1"],
      progress: [{ at: "2026-12-14 09:00:00", pct: 40, text: "sudah update", links: ["https://drive.google.com/file/d/1"] }],
    });
    const second = view({
      id: "b", running: true, endSecs: null, startSecs: 13 * 3600, continuedFrom: "a",
      progress: [{ at: "2026-12-14 14:00:00", pct: 60, text: "lanjut", links: [] }],
    } as Partial<EntryView>);
    const row = toMergedRow(second, [first], fmt, (d) => d);
    assert.deepEqual(row.progress.map((u) => u.pct), [40, 60]);
    assert.equal(row.progress[0]!.owner, "a");
    assert.equal(row.progress[1]!.owner, undefined);
    assert.deepEqual(row.links, ["https://drive.google.com/file/d/1"]);
  });

  it("tanpa sesi sebelumnya, tidak ada yang berubah", () => {
    const only = view({ id: "z", progress: [{ at: "2026-12-14 09:00:00", pct: 10, text: "a", links: [] }] });
    const row = toMergedRow(only, undefined, fmt, (d) => d);
    assert.equal(row.progress.length, 1);
    assert.equal(row.progress[0]!.owner, undefined);
  });

  it("catatan dan alasan sesi lama tetap tersedia tanpa mengubah isian editor sesi terakhir", () => {
    const first = view({
      id: "a", date: "2026-12-13", status: "Tertunda", note: "Menunggu balasan",
      source: "koreksi", correctionReason: "Jam selesai diperbaiki", updatedAt: "2026-12-13 10:00:00",
    });
    const second = view({ id: "b", note: "Sudah dikonfirmasi", continuedFrom: "a" });
    const row = toMergedRow(second, [first], fmt, (d) => d);
    assert.equal(row.note, "Sudah dikonfirmasi");
    assert.equal(row.correctionReason, "");
    assert.deepEqual(row.previousRemarks, [{
      id: "a", date: "2026-12-13", note: "Menunggu balasan", source: "koreksi",
      correctionReason: "Jam selesai diperbaiki", updatedAt: "2026-12-13 10:00:00",
    }]);
  });
});

describe("remarkLines: tulisan sesi sebelumnya ikut daftar Update progress", () => {
  const remark = (over: Record<string, unknown>) => ({ id: "s", date: "2026-12-22", note: "", source: "timer", correctionReason: "", updatedAt: "2026-12-23 02:24:39", ...over });

  it("catatan Tunda/Selesai dan alasan koreksi menjadi baris berlabel, sesi kosong dilewati", () => {
    const lines = remarkLines([
      remark({ id: "a", note: "chat BOT di WA sudah aktif" }),
      remark({ id: "b" }),
      remark({ id: "c", source: "koreksi", correctionReason: "salah jam", note: "" }),
      remark({ id: "d", source: "manual", correctionReason: "lupa input", note: "selesai" }),
    ] as never);
    assert.deepEqual(lines.map((l) => [l.key, l.label]), [["a:note", "Catatan"], ["c:reason", "Dikoreksi"], ["d:note", "Catatan"], ["d:reason", "Diisi manual"]]);
    assert.equal(lines[0]!.at, "2026-12-23 02:24:39");
  });

  it("data lama tanpa waktu memakai tanggal sesinya; tanpa sesi sebelumnya tidak ada baris", () => {
    assert.equal(remarkLines([remark({ note: "x", updatedAt: "" })] as never)[0]!.at, "2026-12-22 00:00:00");
    assert.deepEqual(remarkLines(undefined), []);
  });

  it("sessionRemarks memakai aturan yang sama dengan baris gabungan", () => {
    const a = view({ id: "a", note: "catatan lama", status: "Tertunda" });
    const b = view({ id: "b", running: true, endSecs: null, continuedFrom: "a" } as Partial<EntryView>);
    assert.equal(sessionRemarks([a]).length, 1);
    assert.equal(toMergedRow(b, [a], fmt, (d) => d).previousRemarks.length, 1);
  });
});
