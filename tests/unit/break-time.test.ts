import assert from "node:assert/strict";
import { test } from "node:test";
import { breakLabel, breakMsBetween, breakWindow, breakSecsWithin, inBreak, spansAroundBreak, workHours } from "../../src/domain/break-time";

const h = (hh: number, mm = 0) => hh * 3600 + mm * 60;
// 2026-12-17 Kamis, 2026-12-18 Jumat, 2026-12-19 Sabtu, 2026-12-21 Senin

test("jadwal istirahat per hari, berlaku juga untuk tanggal lama", () => {
  assert.deepEqual(breakWindow("2026-12-21"), { start: h(12), end: h(13) }); // Senin
  assert.deepEqual(breakWindow("2026-12-18"), { start: h(11, 30), end: h(13, 30) }); // Jumat
  assert.equal(breakWindow("2026-12-19"), null); // Sabtu
  assert.deepEqual(breakWindow("2026-12-14"), { start: h(12), end: h(13) }); // catatan lama (Senin)
  assert.equal(breakLabel("2026-12-21"), "Senin-Kamis 12.00-13.00");
  assert.equal(breakLabel("2026-12-18"), "Jumat 11.30-13.30");
});

test("inBreak: awal termasuk, akhir tidak", () => {
  assert.equal(inBreak("2026-12-21", h(12)), true);
  assert.equal(inBreak("2026-12-21", h(12, 59)), true);
  assert.equal(inBreak("2026-12-21", h(13)), false);
  assert.equal(inBreak("2026-12-21", h(11, 59)), false);
  assert.equal(inBreak("2026-12-18", h(13, 29)), true);
});

test("jam kerja timer memotong istirahat yang terlewati", () => {
  assert.equal(workHours("2026-12-21", h(10), h(15)), 4); // Senin 10-15 = 5 j - 1 j
  assert.equal(workHours("2026-12-18", h(10), h(15)), 3); // Jumat 10-15 = 5 j - 2 j
  assert.equal(workHours("2026-12-21", h(12, 30), h(14)), 1); // mulai di tengah istirahat: 1,5 j - 0,5 j
  assert.equal(workHours("2026-12-21", h(12, 10), h(12, 50)), 0); // seluruhnya di dalam istirahat
  assert.equal(workHours("2026-12-21", h(8), h(11)), 3); // tidak menyentuh istirahat
  assert.equal(workHours("2026-12-17", h(10), h(15)), 4); // Kamis, catatan lama ikut dipotong
  assert.equal(workHours("2026-12-19", h(10), h(15)), 5); // Sabtu
});

test("melewati tengah malam: hanya istirahat di hari mulai", () => {
  assert.equal(breakSecsWithin("2026-12-21", h(11), h(23, 59)), 3600);
  assert.equal(workHours("2026-12-21", h(22), h(2)), 4);
});

test("jam berjalan: istirahat dikurangi dari lama sebenarnya", () => {
  const at = (d: string, hh: number, mm = 0) => Date.parse(`${d}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+07:00`);
  assert.equal(breakMsBetween(at("2026-12-21", 10), at("2026-12-21", 15)), 3600_000);
  assert.equal(breakMsBetween(at("2026-12-21", 12, 20), at("2026-12-21", 12, 40)), 20 * 60_000); // masih dalam istirahat
  assert.equal(breakMsBetween(at("2026-12-21", 9), at("2026-12-21", 11)), 0);
  // dua hari: Senin 10:00 -> Selasa 14:00 = istirahat Senin 1 j + Selasa 1 j
  assert.equal(breakMsBetween(at("2026-12-21", 10), at("2026-12-22", 14)), 2 * 3600_000);
  assert.equal(breakMsBetween(at("2026-12-21", 15), at("2026-12-21", 10)), 0);
});

test("garis waktu: pekerjaan melewati istirahat terputus dua (Rabu 12.00-13.00)", () => {
  assert.deepEqual(spansAroundBreak("2026-12-23", h(9), h(15)), [[h(9), h(12)], [h(13), h(15)]]);
});

test("garis waktu: Jumat 11.30-13.30; mulai di dalam istirahat dipotong depan; berakhir di dalam dipotong belakang", () => {
  assert.deepEqual(spansAroundBreak("2026-12-25", h(10), h(14)), [[h(10), h(11, 30)], [h(13, 30), h(14)]]);
  assert.deepEqual(spansAroundBreak("2026-12-23", h(12, 10), h(14)), [[h(13), h(14)]]);
  assert.deepEqual(spansAroundBreak("2026-12-23", h(9), h(12, 30)), [[h(9), h(12)]]);
});

test("garis waktu: di luar istirahat, seluruhnya di dalam istirahat, dan akhir pekan tetap utuh", () => {
  assert.deepEqual(spansAroundBreak("2026-12-23", h(8), h(11)), [[h(8), h(11)]]);
  assert.deepEqual(spansAroundBreak("2026-12-23", h(12, 10), h(12, 30)), [[h(12, 10), h(12, 30)]]);
  assert.deepEqual(spansAroundBreak("2026-12-26", h(9), h(15)), [[h(9), h(15)]]);
});
