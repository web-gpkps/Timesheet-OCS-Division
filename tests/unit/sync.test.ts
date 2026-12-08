import assert from "node:assert/strict";
import { test } from "node:test";
import { MIRROR_TABS, type MirrorTab } from "../../src/sheets/mirror-map";
import { decide, hashCells, mirrorWidth, ownedCells } from "../../src/sync/engine";

const input = MIRROR_TABS.find((t) => t.tab === "Input Harian")!;

test("keputusan baris: selaras, edit Sheet, edit aplikasi, konflik", () => {
  assert.equal(decide("dua-arah", "a", "a", "a"), "sama");
  assert.equal(decide("dua-arah", "a", "a", null), "adopsi");
  assert.equal(decide("dua-arah", "s", "b", "b"), "dari-sheet"); // aplikasi belum berubah
  assert.equal(decide("dua-arah", "b", "d", "b"), "ke-sheet"); // Sheet belum berubah
  assert.equal(decide("dua-arah", "s", "d", "b"), "konflik"); // keduanya berubah
});

test("tanpa dasar: pending (baru dari aplikasi) menang, selain itu Sheet menang", () => {
  assert.equal(decide("dua-arah", "s", "d", null, true), "ke-sheet");
  assert.equal(decide("dua-arah", "s", "d", null, false), "dari-sheet");
  assert.equal(decide("ke-sheet", "s", "d", null, false), "dari-sheet"); // masa peralihan: Log di Sheet tidak ditimpa
});

test("mode ke-sheet dan dari-sheet", () => {
  assert.equal(decide("ke-sheet", "s", "d", "b"), "ke-sheet"); // Log: aplikasi yang benar
  assert.equal(decide("dari-sheet", "s", "d", "b"), "dari-sheet"); // Laporan Direksi: Sheet yang benar
  assert.equal(decide("dari-sheet", "s", "d", null), "dari-sheet");
});

test("sel milik aplikasi: kolom rumus dibuang, ujung kosong dipangkas, dibatasi lebar cermin", () => {
  assert.equal(mirrorWidth(input), 22);
  const row = ["t", "n", "k", "u", 1, 2, "RUMUS-G", "Selesai", "", "", "J", "L", "M", "N", "O", "ID", "", "", "", "", "", "", "di luar lebar"];
  const owned = ownedCells(input, row);
  assert.equal(owned[6], ""); // G rumus
  assert.equal(owned[10], ""); // K rumus
  assert.equal(owned[14], ""); // O rumus
  assert.equal(owned[15], "ID");
  assert.equal(owned.length, 16); // dipangkas sampai sel terisi terakhir (P)
});

test("sidik jari stabil dan peka pada isi", () => {
  assert.equal(hashCells(["a", 1]), hashCells(["a", 1]));
  assert.notEqual(hashCells(["a", 1]), hashCells(["a", "1"]));
  assert.notEqual(hashCells(["a"]), hashCells(["b"]));
});

test("peta cermin: tab dua-arah tidak memuat kolom rumus di data milik aplikasi", () => {
  const tabs: MirrorTab[] = [...MIRROR_TABS];
  assert.ok(tabs.every((t) => t.formulaCols.every(([a, b]) => a >= 1 && b >= a)));
  assert.equal(tabs.find((t) => t.tab === "Log Aktivitas")!.mode, "ke-sheet");
  assert.equal(tabs.find((t) => t.tab === "Laporan Direksi")!.mode, "dari-sheet");
  assert.ok(!tabs.some((t) => t.tab === "Akun"), "Akun tidak boleh dicermin ke Sheet (hash kata sandi)");
});
