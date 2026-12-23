import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chainIds, continuations, sessionChains, type SessionLike } from "../../src/domain/continuation";

const h = (n: number) => n * 3600;
let n = 0;
const s = (over: Partial<SessionLike>): SessionLike => ({
  id: `e${n++}`, name: "Melisa", date: "2026-12-11", activity: "Monitoring", description: "Tugas A",
  startSecs: h(8), endSecs: h(9), status: "Selesai", ...over,
});

describe("continuations", () => {
  it("tautan eksplisit tetap terbaca walau uraian diubah saat mengakhiri (kasus A, B, C, A lanjut)", () => {
    const a = s({ id: "a", status: "Tertunda", startSecs: h(8), endSecs: h(9) });
    const b = s({ id: "b", activity: "Lain", description: "Tugas B", startSecs: h(9), endSecs: h(10) });
    const c = s({ id: "c", activity: "Lain", description: "Tugas C", startSecs: h(10), endSecs: h(11) });
    const a2 = s({ id: "a2", description: "Tugas A lengkap", startSecs: h(11), endSecs: h(12), continuedFrom: "a" });
    const map = continuations([a, b, c, a2]);
    assert.equal(map.get("a"), "a2");
    assert.equal(map.has("b"), false);
    assert.equal(map.has("c"), false);
  });

  it("rantai A -> A' -> A'' menggantikan tiap sesi lama", () => {
    const a = s({ id: "a", status: "Tertunda", startSecs: h(8), endSecs: h(9) });
    const a2 = s({ id: "a2", status: "Tertunda", startSecs: h(10), endSecs: h(11), continuedFrom: "a" });
    const a3 = s({ id: "a3", startSecs: h(12), endSecs: h(13), continuedFrom: "a2" });
    const map = continuations([a, a2, a3]);
    assert.equal(map.get("a"), "a2");
    assert.equal(map.get("a2"), "a3");
    assert.equal(map.has("a3"), false);
  });

  it("Lanjutkan task pada pekerjaan Selesai juga menyatukan sesi", () => {
    const a = s({ id: "a", status: "Selesai" });
    const a2 = s({ id: "a2", startSecs: h(10), endSecs: h(11), continuedFrom: "a" });
    assert.equal(continuations([a, a2]).get("a"), "a2");
  });

  it("tautan boleh melintasi hari, tetapi tidak ke orang lain, dan sesi yang masih berjalan tidak digantikan", () => {
    const old = s({ id: "old", date: "2026-12-10", status: "Tertunda" });
    const other = s({ id: "x", name: "Safitri", status: "Tertunda" });
    const running = s({ id: "run", endSecs: null, status: "Proses" });
    const cont = s({ id: "c1", startSecs: h(12), endSecs: null, continuedFrom: "old" });
    const cont2 = s({ id: "c2", startSecs: h(13), endSecs: null, continuedFrom: "x" });
    const cont3 = s({ id: "c3", startSecs: h(14), endSecs: null, continuedFrom: "run" });
    const map = continuations([old, other, running, cont, cont2, cont3]);
    assert.equal(map.get("old"), "c1");
    assert.equal(map.size, 1);
  });

  it("data lama: Tertunda kemarin disusul pekerjaan dengan uraian sama persis hari ini dianggap dilanjutkan", () => {
    const old = s({ id: "old", date: "2026-12-10", status: "Tertunda" });
    const today = s({ id: "t", date: "2026-12-11", startSecs: h(9), endSecs: h(10) });
    assert.equal(continuations([old, today]).get("old"), "t");
    // Uraian yang hanya mirip tidak ditebak lintas hari.
    const similar = s({ id: "sim", date: "2026-12-11", description: "Tugas A lengkap", startSecs: h(9), endSecs: h(10) });
    assert.equal(continuations([old, similar]).size, 0);
  });

  it("sessionChains: sesi terakhir membawa sesi-sesi sebelumnya (terlama dulu), sesi lama dinyatakan digantikan", () => {
    const a = s({ id: "a", status: "Tertunda", startSecs: h(8), endSecs: h(9) });
    const a2 = s({ id: "a2", status: "Tertunda", startSecs: h(10), endSecs: h(11), continuedFrom: "a" });
    const a3 = s({ id: "a3", startSecs: h(12), endSecs: h(13), continuedFrom: "a2" });
    const other = s({ id: "o", description: "Lain", startSecs: h(14), endSecs: h(15) });
    const { superseded, before } = sessionChains([a, a2, a3, other]);
    assert.deepEqual([...superseded].sort(), ["a", "a2"]);
    assert.deepEqual(before.get("a3")?.map((e) => e.id), ["a", "a2"]);
    assert.equal(before.has("o"), false);
  });

  it("data lama tanpa tautan: Tertunda disusul sesi dengan uraian yang sama disatukan", () => {
    const a = s({ id: "a", status: "Tertunda", startSecs: h(8), endSecs: h(9) });
    const a2 = s({ id: "a2", startSecs: h(10), endSecs: h(11) });
    assert.equal(continuations([a, a2]).get("a"), "a2");
    // Uraian yang hanya dilengkapi tetap dikenali; yang sama sekali berbeda tidak ditebak.
    const longer = s({ id: "l", description: "Tugas A selesai dikerjakan lengkap", startSecs: h(10), endSecs: h(11) });
    assert.equal(continuations([a, longer]).get("a"), "l");
    const a3 = s({ id: "a3", description: "Lain", startSecs: h(12), endSecs: h(13) });
    assert.equal(continuations([a, a3]).size, 0);
  });
});

describe("chainIds", () => {
  it("mengumpulkan semua sesi satu pekerjaan, sebelum dan sesudah sesi yang diminta, tanpa pekerjaan lain", () => {
    const a = s({ id: "a", status: "Tertunda" });
    const b = s({ id: "b", status: "Tertunda", continuedFrom: "a", startSecs: h(10), endSecs: h(11) });
    const c = s({ id: "c", continuedFrom: "b", startSecs: h(12), endSecs: h(13) });
    const other = s({ id: "x", activity: "Lain", description: "Tugas X" });
    assert.deepEqual(chainIds([a, b, c, other], "c").sort(), ["a", "b", "c"]);
    assert.deepEqual(chainIds([a, b, c, other], "a").sort(), ["a", "b", "c"]);
    assert.deepEqual(chainIds([a, b, c, other], "x"), ["x"]);
  });
});
