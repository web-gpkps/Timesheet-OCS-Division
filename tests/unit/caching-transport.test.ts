import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CachingTransport } from "../../src/sheets/caching-transport";
import { MemorySheetsTransport } from "../../src/sheets/memory-transport";
import { FreshRequests, MASTER_STALE_MS, MASTER_TTL_MS, mayServeStale, staleAllowed } from "../../src/sheets/stale-policy";
import { SwrCell } from "../../src/sheets/swr-cell";
import type { CellValue, RangeUpdate, SheetsTransport } from "../../src/sheets/transport";

class Fake implements SheetsTransport {
  reads = 0;
  fail = false;
  value = "a";
  async readRange(): Promise<CellValue[][]> {
    this.reads++;
    if (this.fail) throw Object.assign(new Error("quota"), { code: 429 });
    return [[this.value]];
  }
  async writeRanges(_u: readonly RangeUpdate[]) { this.value = "b"; }
  async appendRows() {}
  async clearRanges() {}
}

describe("CachingTransport", () => {
  it("memakai cache pendek untuk pembacaan halaman dan segar untuk yang lain", async () => {
    let t = 0;
    const fake = new Fake();
    const c = new CachingTransport(fake, { now: () => t });
    await c.readRange("x", { cacheMs: 10_000 });
    t = 5_000;
    await c.readRange("x", { cacheMs: 10_000 });
    assert.equal(fake.reads, 1);
    await c.readRange("x"); // tanpa opsi: selalu segar
    assert.equal(fake.reads, 2);
    t = 20_000;
    await c.readRange("x", { cacheMs: 10_000 });
    assert.equal(fake.reads, 3);
  });

  it("membagi pembacaan yang sedang berjalan", async () => {
    const fake = new Fake();
    const c = new CachingTransport(fake);
    await Promise.all([c.readRange("x"), c.readRange("x"), c.readRange("x")]);
    assert.equal(fake.reads, 1);
  });

  it("penulisan ke tab itu membuat baca berikutnya melihat data baru", async () => {
    const fake = new Fake();
    const c = new CachingTransport(fake);
    assert.deepEqual(await c.readRange("x!A1:A", { cacheMs: 60_000 }), [["a"]]);
    await c.writeRanges([{ range: "x!A1", values: [["b"]] }]);
    assert.deepEqual(await c.readRange("x!A1:A", { cacheMs: 60_000 }), [["b"]]);
  });

  it("memakai cadangan saat Google menolak, tetapi tidak untuk pembacaan tanpa opsi", async () => {
    let t = 0;
    const fake = new Fake();
    const c = new CachingTransport(fake, { now: () => t });
    await c.readRange("x", { cacheMs: 0 });
    fake.fail = true;
    t = 30_000;
    assert.deepEqual(await c.readRange("x", { cacheMs: 0 }), [["a"]]);
    await assert.rejects(c.readRange("x"));
    t = 11 * 60_000; // cadangan terlalu tua
    await assert.rejects(c.readRange("x", { cacheMs: 0 }));
  });

  it("jatah per menit habis: pakai cadangan, tidak menambah beban ke Google", async () => {
    let t = 0;
    const fake = new Fake();
    const c = new CachingTransport(fake, { now: () => t, readsPerMinute: 3 });
    for (let i = 0; i < 3; i++) { await c.readRange(`r${i}`, { cacheMs: 0 }); }
    const before = fake.reads;
    t = 1_000;
    await c.readRange("r0", { cacheMs: 0 });
    assert.equal(fake.reads, before);
    t = 61_000;
    await c.readRange("r0", { cacheMs: 0 });
    assert.equal(fake.reads, before + 1);
  });
});

/** Transport tiruan yang mencatat panggilan ke "Google" dan bisa ditahan/digagalkan dari uji. */
class Upstream implements SheetsTransport {
  readonly memory: MemorySheetsTransport;
  singles: string[] = [];
  batches: string[][] = [];
  writes = 0;
  failWrite = false;
  failRead = false;
  hold: Promise<void> | null = null;
  batchable = true;

  constructor(initial: Record<string, CellValue[][]>) {
    this.memory = new MemorySheetsTransport(initial);
    this.readRanges = this.batchable ? this.batch.bind(this) : undefined;
  }

  readRanges?: (ranges: readonly string[]) => Promise<CellValue[][][]>;

  private async gate(): Promise<void> {
    if (this.failRead) throw Object.assign(new Error("quota"), { code: 429 });
    // Hasil dibaca sebelum menunggu: pembacaan yang sudah berangkat melihat data saat itu.
    await this.hold;
  }

  async readRange(range: string): Promise<CellValue[][]> {
    this.singles.push(range);
    const rows = await this.memory.readRange(range);
    await this.gate();
    return rows;
  }

  private async batch(ranges: readonly string[]): Promise<CellValue[][][]> {
    this.batches.push([...ranges]);
    const out = await Promise.all(ranges.map((r) => this.memory.readRange(r)));
    await this.gate();
    return out;
  }

  async writeRanges(updates: readonly RangeUpdate[]): Promise<void> {
    this.writes++;
    if (this.failWrite) throw new Error("write gagal");
    await this.memory.writeRanges(updates);
  }
  async appendRows(tab: string, values: readonly CellValue[][]): Promise<void> {
    this.writes++;
    if (this.failWrite) throw new Error("write gagal");
    await this.memory.appendRows(tab, values);
  }
  async clearRanges(ranges: readonly string[]): Promise<void> {
    this.writes++;
    if (this.failWrite) throw new Error("write gagal");
    await this.memory.clearRanges(ranges);
  }

  get reads(): number {
    return this.singles.length + this.batches.length;
  }
}

const sheet = (): Record<string, CellValue[][]> => ({
  A: [["h"], ["a1", "a2", "a3"], ["b1", "b2"]],
  B: [["x"], ["y"]],
  C: [["c1"]],
});
const A_RANGE = "'A'!A2:C";
const B_RANGE = "'B'!A2:B";
const C_RANGE = "'C'!A1:A";

function deferred(): { promise: Promise<void>; release: () => void } {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("CachingTransport: penggabungan baca", () => {
  it("semua baca dalam satu tick menjadi satu panggilan upstream dengan urutan sesuai permintaan", async () => {
    const up = new Upstream(sheet());
    const c = new CachingTransport(up);
    const [c1, a1, b1] = await Promise.all([c.readRange(C_RANGE), c.readRange(A_RANGE), c.readRange(B_RANGE)]);
    assert.deepEqual(up.batches, [[C_RANGE, A_RANGE, B_RANGE]]);
    assert.equal(up.singles.length, 0);
    assert.deepEqual(c1, [["c1"]]);
    assert.deepEqual(a1, [["a1", "a2", "a3"], ["b1", "b2"]]);
    assert.deepEqual(b1, [["y"]]);
    assert.equal(c.recentUpstreamReads, 1, "satu batch dihitung satu baca");
  });

  it("satu range saja memakai readRange biasa", async () => {
    const up = new Upstream(sheet());
    const c = new CachingTransport(up);
    await c.readRange(A_RANGE);
    assert.deepEqual(up.singles, [A_RANGE]);
    assert.equal(up.batches.length, 0);
  });

  it("range yang sama dalam satu tick dikirim sekali (single-flight)", async () => {
    const up = new Upstream(sheet());
    const c = new CachingTransport(up);
    const results = await Promise.all([c.readRange(A_RANGE), c.readRange(B_RANGE), c.readRange(A_RANGE)]);
    assert.deepEqual(up.batches, [[A_RANGE, B_RANGE]]);
    assert.deepEqual(results[0], results[2]);
  });

  it("baca di tick berikutnya menjadi batch tersendiri", async () => {
    const up = new Upstream(sheet());
    const c = new CachingTransport(up);
    await c.readRange(A_RANGE);
    await Promise.all([c.readRange(B_RANGE), c.readRange(C_RANGE)]);
    assert.deepEqual(up.singles, [A_RANGE]);
    assert.deepEqual(up.batches, [[B_RANGE, C_RANGE]]);
  });

  it("galat batch diteruskan ke semua pemanggil", { timeout: 5_000 }, async () => {
    const up = new Upstream(sheet());
    up.failRead = true;
    const c = new CachingTransport(up);
    const results = await Promise.allSettled([c.readRange(A_RANGE), c.readRange(B_RANGE), c.readRange(C_RANGE)]);
    assert.deepEqual(results.map((r) => r.status), ["rejected", "rejected", "rejected"]);
    up.failRead = false;
    assert.deepEqual(await c.readRange(B_RANGE), [["y"]], "sesudah gagal, baca berikutnya berangkat lagi");
  });

  it("galat batch: pembaca halaman memakai cadangan masing-masing", async () => {
    let t = 0;
    const up = new Upstream(sheet());
    const c = new CachingTransport(up, { now: () => t });
    await Promise.all([c.readRange(A_RANGE, { cacheMs: 0 }), c.readRange(B_RANGE, { cacheMs: 0 })]);
    up.failRead = true;
    t = 30_000;
    const [a, b] = await Promise.all([c.readRange(A_RANGE, { cacheMs: 0 }), c.readRange(B_RANGE, { cacheMs: 0 })]);
    assert.deepEqual(a, [["a1", "a2", "a3"], ["b1", "b2"]]);
    assert.deepEqual(b, [["y"]]);
  });

  it("transport tanpa readRanges: tiap range dibaca sendiri dan dihitung sendiri", async () => {
    const up = new Upstream(sheet());
    up.readRanges = undefined;
    const c = new CachingTransport(up);
    await Promise.all([c.readRange(A_RANGE), c.readRange(B_RANGE)]);
    assert.deepEqual(up.singles.sort(), [A_RANGE, B_RANGE].sort());
    assert.equal(c.recentUpstreamReads, 2);
  });
});

describe("CachingTransport: stale-while-revalidate", () => {
  const OPTIONS = { cacheMs: 10_000, staleMs: 600_000 };

  function build() {
    let t = 0;
    const up = new Upstream(sheet());
    const background: Promise<unknown>[] = [];
    let stale = 0;
    const c = new CachingTransport(up, {
      now: () => t,
      background: (task) => { background.push(task); },
      onStale: () => { stale++; },
    });
    return { up, c, background, staleCount: () => stale, at: (ms: number) => { t = ms; } };
  }

  it("segar: di bawah cacheMs dipakai tanpa ke Google", async () => {
    const { up, c, at, staleCount } = build();
    await c.readRange(A_RANGE, OPTIONS);
    at(9_999);
    await c.readRange(A_RANGE, OPTIONS);
    assert.equal(up.reads, 1);
    assert.equal(staleCount(), 0);
  });

  it("basi: cache dikembalikan seketika, satu penyegaran latar berangkat, dan ditandai basi", async () => {
    const { up, c, at, background, staleCount } = build();
    await c.readRange(A_RANGE, OPTIONS);
    await up.memory.writeRanges([{ range: "'A'!A2", values: [["dari instance lain"]] }]);
    at(60_000);
    const hold = deferred();
    up.hold = hold.promise;

    const answer = await c.readRange(A_RANGE, OPTIONS); // tidak menunggu `hold`
    assert.deepEqual(answer[0], ["a1", "a2", "a3"], "data lama dikembalikan seketika");
    assert.equal(staleCount(), 1);
    assert.equal(background.length, 1, "penyegaran dititipkan ke background");
    await settle();
    assert.equal(up.reads, 2, "satu penyegaran berangkat");

    hold.release();
    await background[0];
    at(61_000);
    assert.deepEqual((await c.readRange(A_RANGE, OPTIONS))[0], ["dari instance lain", "a2", "a3"], "hasil penyegaran tersimpan");
    assert.equal(up.reads, 2);
  });

  it("permintaan kedua saat penyegaran berjalan menunggu penyegaran itu, bukan menerima data basi lagi", async () => {
    const { up, c, at, background, staleCount } = build();
    await c.readRange(A_RANGE, OPTIONS);
    await up.memory.writeRanges([{ range: "'A'!A2", values: [["baru"]] }]);
    at(60_000);
    const hold = deferred();
    up.hold = hold.promise;

    await c.readRange(A_RANGE, OPTIONS); // memulai penyegaran
    let second: CellValue[][] | undefined;
    const waiting = c.readRange(A_RANGE, OPTIONS).then((rows) => { second = rows; });
    await settle();
    assert.equal(second, undefined, "masih menunggu");
    hold.release();
    await waiting;
    assert.deepEqual(second![0], ["baru", "a2", "a3"]);
    assert.equal(up.reads, 2, "tetap satu penyegaran");
    assert.equal(staleCount(), 1, "permintaan kedua tidak ditandai basi");
    await background[0];
  });

  it("di atas staleMs: menunggu baca seperti biasa", async () => {
    const { up, c, at, staleCount } = build();
    await c.readRange(A_RANGE, OPTIONS);
    await up.memory.writeRanges([{ range: "'A'!A2", values: [["baru"]] }]);
    at(600_001);
    const rows = await c.readRange(A_RANGE, OPTIONS);
    assert.deepEqual(rows[0], ["baru", "a2", "a3"]);
    assert.equal(staleCount(), 0);
  });

  it("tanpa cache: menunggu baca dan tidak ditandai basi", async () => {
    const { up, c, staleCount } = build();
    assert.deepEqual(await c.readRange(B_RANGE, OPTIONS), [["y"]]);
    assert.equal(up.reads, 1);
    assert.equal(staleCount(), 0);
  });

  it("tanpa staleMs perilaku lama: di atas cacheMs menunggu baca", async () => {
    const { up, c, at, staleCount } = build();
    await c.readRange(A_RANGE, { cacheMs: 10_000 });
    await up.memory.writeRanges([{ range: "'A'!A2", values: [["baru"]] }]);
    at(20_000);
    assert.deepEqual((await c.readRange(A_RANGE, { cacheMs: 10_000 }))[0], ["baru", "a2", "a3"]);
    assert.equal(staleCount(), 0);
  });

  it("baca tanpa opsi tidak pernah basi, walau ada cache di jendela basi", async () => {
    const { up, c, at } = build();
    await c.readRange(A_RANGE, OPTIONS);
    await up.memory.writeRanges([{ range: "'A'!A2", values: [["baru"]] }]);
    at(60_000);
    assert.deepEqual((await c.readRange(A_RANGE))[0], ["baru", "a2", "a3"]);
  });

  it("penyegaran latar yang gagal tidak menjadi galat tak tertangani dan cache lama tetap dipakai", async () => {
    const { up, c, at, background } = build();
    await c.readRange(A_RANGE, OPTIONS);
    at(60_000);
    up.failRead = true;
    assert.deepEqual((await c.readRange(A_RANGE, OPTIONS))[0], ["a1", "a2", "a3"]);
    await background[0]; // tidak menolak
    up.failRead = false;
    at(61_000);
    assert.deepEqual((await c.readRange(A_RANGE, OPTIONS))[0], ["a1", "a2", "a3"], "masih di jendela basi: dilayani cache lagi");
  });

  it("penyegaran basi dari beberapa range dalam satu tick menjadi satu batch", async () => {
    const { up, c, at } = build();
    await Promise.all([c.readRange(A_RANGE, OPTIONS), c.readRange(B_RANGE, OPTIONS), c.readRange(C_RANGE, OPTIONS)]);
    at(60_000);
    await Promise.all([c.readRange(A_RANGE, OPTIONS), c.readRange(B_RANGE, OPTIONS), c.readRange(C_RANGE, OPTIONS)]);
    await settle();
    assert.equal(up.batches.length, 2, "baca awal 1 batch + penyegaran 1 batch");
    assert.equal(up.singles.length, 0);
  });
});

describe("CachingTransport: invalidasi per tab dan write-through", () => {
  const OPTIONS = { cacheMs: 600_000 };

  it("menulis ke satu tab tidak membuang cache tab lain", async () => {
    const up = new Upstream(sheet());
    const c = new CachingTransport(up);
    await Promise.all([c.readRange(A_RANGE, OPTIONS), c.readRange(B_RANGE, OPTIONS)]);
    await c.writeRanges([{ range: "'A'!A2", values: [["baru"]] }]);
    await c.appendRows("A", [["z"]]);
    const before = up.reads;
    assert.deepEqual(await c.readRange(B_RANGE, OPTIONS), [["y"]]);
    assert.equal(up.reads, before, "tab B tetap dari cache");
  });

  it("writeRanges yang berhasil menambal cache tab itu tanpa baca ulang", async () => {
    const up = new Upstream(sheet());
    const c = new CachingTransport(up);
    await c.readRange(A_RANGE, OPTIONS);
    const before = up.reads;
    await c.writeRanges([
      { range: "'A'!B2:C2", values: [["B", "C"]] },
      { range: "'A'!A4:B4", values: [["n1", "n2"]] },
    ]);
    assert.deepEqual(await c.readRange(A_RANGE, OPTIONS), [["a1", "B", "C"], ["b1", "b2"], ["n1", "n2"]]);
    assert.equal(up.reads, before);
    assert.deepEqual(await up.memory.readRange(A_RANGE), await c.readRange(A_RANGE, OPTIONS), "sama dengan isi sheet sesungguhnya");
  });

  it("tambalan mengikuti semantik sheet: sel kosong di ujung baris dipangkas, baris kosong di akhir dibuang", async () => {
    const up = new Upstream(sheet());
    const c = new CachingTransport(up);
    await c.readRange(A_RANGE, OPTIONS);
    await c.writeRanges([
      { range: "'A'!C2", values: [[""]] },
      { range: "'A'!A3:B3", values: [["", ""]] },
    ]);
    assert.deepEqual(await c.readRange(A_RANGE, OPTIONS), [["a1", "a2"]]);
    assert.deepEqual(await up.memory.readRange(A_RANGE), await c.readRange(A_RANGE, OPTIONS));
  });

  it("tambalan hanya menyentuh sel di dalam jendela range yang tersimpan", async () => {
    const up = new Upstream(sheet());
    const c = new CachingTransport(up);
    await c.readRange("'A'!B2:B3", OPTIONS);
    await c.writeRanges([{ range: "'A'!A2:C2", values: [["x", "y", "z"]] }]);
    assert.deepEqual(await c.readRange("'A'!B2:B3", OPTIONS), [["y"], ["b2"]]);
    assert.deepEqual(await up.memory.readRange("'A'!B2:B3"), await c.readRange("'A'!B2:B3", OPTIONS));
  });

  it("clearRanges yang berhasil menambal cache, termasuk memangkas", async () => {
    const up = new Upstream(sheet());
    const c = new CachingTransport(up);
    await c.readRange(A_RANGE, OPTIONS);
    const before = up.reads;
    await c.clearRanges(["'A'!B2:C2", "'A'!A3:B3"]);
    assert.deepEqual(await c.readRange(A_RANGE, OPTIONS), [["a1"]]);
    assert.equal(up.reads, before);
    assert.deepEqual(await up.memory.readRange(A_RANGE), await c.readRange(A_RANGE, OPTIONS));
  });

  it("appendRows membuang cache tab itu saja", async () => {
    const up = new Upstream(sheet());
    const c = new CachingTransport(up);
    await Promise.all([c.readRange(A_RANGE, OPTIONS), c.readRange(B_RANGE, OPTIONS)]);
    await c.appendRows("A", [["baru"]]);
    const before = up.reads;
    const rows = await c.readRange(A_RANGE, OPTIONS);
    assert.equal(up.reads, before + 1, "tab A dibaca ulang");
    assert.deepEqual(rows[rows.length - 1], ["baru"]);
    await c.readRange(B_RANGE, OPTIONS);
    assert.equal(up.reads, before + 1, "tab B tidak");
  });

  it("baca yang berangkat sebelum penulisan tidak disimpan sesudahnya", async () => {
    const up = new Upstream(sheet());
    const c = new CachingTransport(up);
    const hold = deferred();
    up.hold = hold.promise;
    const early = c.readRange(A_RANGE, OPTIONS); // data lama ikut berangkat
    await settle();
    up.hold = null;
    await c.writeRanges([{ range: "'A'!A2", values: [["baru"]] }]);
    hold.release();
    await early;
    const rows = await c.readRange(A_RANGE, OPTIONS);
    assert.deepEqual(rows[0], ["baru", "a2", "a3"], "hasil lama tidak menimpa data sesudah tulis");
  });

  it("baca yang berangkat selama penulisan juga tidak disimpan", async () => {
    const up = new Upstream(sheet());
    const c = new CachingTransport(up);
    const hold = deferred();
    const inner = up.memory.writeRanges.bind(up.memory);
    up.memory.writeRanges = async (u) => { await hold.promise; await inner(u); };
    const writing = c.writeRanges([{ range: "'A'!A2", values: [["baru"]] }]);
    await settle();
    const during = await c.readRange(A_RANGE, OPTIONS); // membaca data sebelum tulis selesai
    assert.deepEqual(during[0], ["a1", "a2", "a3"]);
    hold.release();
    await writing;
    assert.deepEqual((await c.readRange(A_RANGE, OPTIONS))[0], ["baru", "a2", "a3"]);
  });

  it("pembaca sesudah penulisan tidak ikut membaca yang sudah berangkat sebelumnya", { timeout: 5_000 }, async () => {
    const up = new Upstream(sheet());
    const c = new CachingTransport(up);
    const hold = deferred();
    up.hold = hold.promise;
    const early = c.readRange(A_RANGE);
    await settle();
    up.hold = null;
    await c.writeRanges([{ range: "'A'!A2", values: [["baru"]] }]);
    const late = await c.readRange(A_RANGE);
    assert.deepEqual(late[0], ["baru", "a2", "a3"]);
    hold.release();
    assert.deepEqual((await early)[0], ["a1", "a2", "a3"]);
  });

  it("penulisan yang gagal membuang cache tab itu dan melempar galatnya", async () => {
    const up = new Upstream(sheet());
    const c = new CachingTransport(up);
    await Promise.all([c.readRange(A_RANGE, OPTIONS), c.readRange(B_RANGE, OPTIONS)]);
    up.failWrite = true;
    await assert.rejects(c.writeRanges([{ range: "'A'!A2", values: [["x"]] }]), /write gagal/);
    up.failWrite = false;
    const before = up.reads;
    await c.readRange(A_RANGE, OPTIONS);
    assert.equal(up.reads, before + 1, "tab A dibaca ulang");
    await c.readRange(B_RANGE, OPTIONS);
    assert.equal(up.reads, before + 1, "tab B tetap dari cache");
  });

  it("tulis lintas tab menyentuh kedua tab dan tidak yang lain", async () => {
    const up = new Upstream(sheet());
    const c = new CachingTransport(up);
    await Promise.all([c.readRange(A_RANGE, OPTIONS), c.readRange(B_RANGE, OPTIONS), c.readRange(C_RANGE, OPTIONS)]);
    await c.writeRanges([
      { range: "'A'!A2", values: [["a"]] },
      { range: "'B'!A2", values: [["b"]] },
    ]);
    const before = up.reads;
    assert.deepEqual((await c.readRange(A_RANGE, OPTIONS))[0], ["a", "a2", "a3"]);
    assert.deepEqual(await c.readRange(B_RANGE, OPTIONS), [["b"]]);
    assert.deepEqual(await c.readRange(C_RANGE, OPTIONS), [["c1"]]);
    assert.equal(up.reads, before, "semuanya dari cache");
  });
});

describe("SwrCell (data master dan sesi)", () => {
  /** Sumber yang bisa diubah dari uji: `account` meniru status akun di sheet. */
  function build() {
    let t = 0;
    const source = { account: "aktif" };
    const loads: string[] = [];
    const gate: { current: Promise<void> | null } = { current: null };
    const background: Promise<unknown>[] = [];
    let stale = 0;
    const cell = new SwrCell<string>({
      ttlMs: 20_000,
      staleMs: 600_000,
      now: () => t,
      load: async (mode) => {
        loads.push(mode);
        const value = source.account;
        await gate.current;
        return value;
      },
      background: (task) => { background.push(task); },
      onStale: () => { stale++; },
    });
    return { cell, source, loads, gate, background, staleCount: () => stale, at: (ms: number) => { t = ms; } };
  }

  it("segar: dipakai apa adanya, tanpa baca ulang", async () => {
    const { cell, loads, at, staleCount } = build();
    assert.equal(await cell.read(), "aktif");
    at(19_999);
    assert.equal(await cell.read(), "aktif");
    assert.deepEqual(loads, ["cold"]);
    assert.equal(staleCount(), 0);
  });

  it("sesudah ttl: satu permintaan dilayani data lama, penyegaran satu kali, permintaan berikutnya menunggunya", async () => {
    const { cell, source, loads, gate, background, at, staleCount } = build();
    await cell.read();
    source.account = "nonaktif"; // diubah dari instance lain
    at(20_000);
    const hold = deferred();
    gate.current = hold.promise;

    assert.equal(await cell.read(), "aktif", "satu permintaan masih melihat data lama");
    assert.equal(staleCount(), 1);
    let next: string | undefined;
    const waiting = cell.read().then((v) => { next = v; });
    await settle();
    assert.equal(next, undefined, "permintaan kedua menunggu penyegaran");
    hold.release();
    await waiting;
    assert.equal(next, "nonaktif", "permintaan kedua sudah melihat perubahan");
    await background[0];
    assert.equal(await cell.read(), "nonaktif");
    assert.deepEqual(loads, ["cold", "refresh"], "hanya satu penyegaran");
  });

  it("batas kebasian akun: paling lama ttl, ditambah satu permintaan; permintaan sesudahnya selalu segar", async () => {
    const { cell, source, gate, at } = build();
    await cell.read();                 // t=0: akun aktif tersimpan
    source.account = "nonaktif";       // t=1s: dinonaktifkan di instance lain
    at(1_000);
    for (const ms of [5_000, 19_999]) { // di dalam ttl: tetap lama (sama seperti sebelum perubahan ini)
      at(ms);
      assert.equal(await cell.read(), "aktif");
    }
    const hold = deferred();
    gate.current = hold.promise;
    at(9 * 60_000);                    // satu permintaan sesudah ttl, walau data sudah 9 menit
    assert.equal(await cell.read(), "aktif");
    const second = cell.read();        // permintaan kedua tidak lagi mendapat data lama
    hold.release();
    assert.equal(await second, "nonaktif");
  });

  it("request yang memulai penyegaran tetap mendapat nilai lama yang sama; request lain menunggu", async () => {
    let t = 0;
    let current: object | undefined;
    let version = "v1";
    const gate: { current: Promise<void> | null } = { current: null };
    const cell = new SwrCell<string>({
      ttlMs: 20_000, staleMs: 600_000, now: () => t,
      scope: () => current,
      load: async () => { const value = version; await gate.current; return value; },
    });
    await cell.read();
    version = "v2";
    t = 30_000;
    const hold = deferred();
    gate.current = hold.promise;

    const requestA = {};
    current = requestA;
    assert.equal(await cell.read(), "v1");        // pemanggil pertama: memulai penyegaran
    assert.equal(await cell.read(), "v1");        // pemanggil kedua di request yang sama: tidak menunggu

    current = {};                                 // request lain
    let other: string | undefined;
    const waiting = cell.read().then((v) => { other = v; });
    await settle();
    assert.equal(other, undefined);
    hold.release();
    await waiting;
    assert.equal(other, "v2");
  });

  it("tanpa identitas request pemanggil kedua tetap menunggu (jalan aman)", async () => {
    const { cell, source, gate, at } = build();
    await cell.read();
    source.account = "nonaktif";
    at(30_000);
    const hold = deferred();
    gate.current = hold.promise;
    assert.equal(await cell.read(), "aktif");
    const second = cell.read();
    hold.release();
    assert.equal(await second, "nonaktif");
  });

  it("lebih tua dari staleMs: menunggu baca, bukan data lama", async () => {
    const { cell, source, loads, at, staleCount } = build();
    await cell.read();
    source.account = "nonaktif";
    at(600_000);
    assert.equal(await cell.read(), "nonaktif");
    assert.deepEqual(loads, ["cold", "refresh"]);
    assert.equal(staleCount(), 0);
  });

  it("invalidate membuang nilai sepenuhnya dan penyegaran yang berangkat sebelumnya tidak menimpanya", async () => {
    const { cell, source, gate, background, loads, at } = build();
    await cell.read();
    at(30_000);
    const hold = deferred();
    gate.current = hold.promise;
    await cell.read();                 // memulai penyegaran yang membawa data "aktif"
    source.account = "diubah aplikasi";
    cell.invalidate();                 // tulisan lewat aplikasi
    gate.current = null;
    assert.equal(await cell.read(), "diubah aplikasi");
    hold.release();
    await background[0];
    assert.equal(await cell.read(), "diubah aplikasi", "hasil lama tidak menimpa");
    assert.deepEqual(loads, ["cold", "refresh", "cold"]);
  });

  it("penyegaran gagal: yang menunggu menerima galat, dan nilai lama tetap melayani sesudahnya", async () => {
    let t = 0;
    let failWith: Promise<void> | null = null;
    const background: Promise<unknown>[] = [];
    const cell = new SwrCell<string>({
      ttlMs: 20_000, staleMs: 600_000, now: () => t,
      load: async () => { if (failWith) await failWith; return "lama"; },
      background: (task) => { background.push(task); },
    });
    await cell.read();
    t = 30_000;
    const hold = deferred();
    failWith = hold.promise.then(() => { throw new Error("google"); });
    assert.equal(await cell.read(), "lama");
    const waiting = assert.rejects(cell.read(), /google/);
    hold.release();
    await waiting;
    await background[0];
    failWith = null;
    assert.equal(await cell.read(), "lama", "masih di jendela basi");
  });

  it("pemuatan awal yang gagal tidak disimpan", async () => {
    let fail = true;
    const cell = new SwrCell<string>({
      ttlMs: 20_000, staleMs: 600_000,
      load: async () => { if (fail) throw new Error("google"); return "ok"; },
    });
    await assert.rejects(cell.read());
    fail = false;
    assert.equal(await cell.read(), "ok");
  });
});

describe("kebijakan basi master: hanya render GET (D17)", () => {
  const headers = (init: Record<string, string>) => ({ get: (name: string) => init[name.toLowerCase()] ?? null });

  it("konstanta terkunci: TTL 20 s seperti main, jendela basi tidak melebihi 10 menit", () => {
    assert.equal(MASTER_TTL_MS, 20_000);
    assert.ok(MASTER_STALE_MS <= 10 * 60_000, "menaikkan jendela basi harus terlihat di review");
  });

  // Header nyata yang diterima `headers()` di Next 15.5 (`next start`), `rsc` sudah dibuang oleh Next.
  const RSC_FETCH = { accept: "*/*", "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" };
  const ACTION = {
    "content-length": "60", "next-action": "40cd74aa805c", accept: "text/x-component",
    "content-type": "text/plain;charset=UTF-8", origin: "http://localhost:3132",
    "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
  };

  it("daftar putih: hanya navigasi/prefetch RSC dan dokumen HTML yang boleh basi", () => {
    assert.equal(staleAllowed(headers(RSC_FETCH)), true, "navigasi atau prefetch RSC (header nyata)");
    assert.equal(staleAllowed(headers({ rsc: "1" })), true, "rsc bila Next menyisakannya");
    assert.equal(staleAllowed(headers({ accept: "text/html,application/xhtml+xml", "sec-fetch-dest": "document" })), true, "dokumen");
  });

  it("server action, request dengan badan atau origin, dan yang tidak jelas selalu segar", () => {
    assert.equal(staleAllowed(headers(ACTION)), false, "server action (header nyata)");
    assert.equal(staleAllowed(headers({ ...RSC_FETCH, "next-action": "abc" })), false, "next-action menang");
    assert.equal(staleAllowed(headers({ ...ACTION, "next-action": "" , accept: "*/*" })), false, "next-action kosong tetap dianggap ada");
    assert.equal(staleAllowed(headers({ ...RSC_FETCH, "content-type": "multipart/form-data; boundary=x" })), false, "upload bukti (content-type saja)");
    assert.equal(staleAllowed(headers({ ...RSC_FETCH, "content-length": "0" })), false, "POST tanpa badan (content-length saja)");
    assert.equal(staleAllowed(headers({ ...RSC_FETCH, origin: "http://x" })), false, "origin hanya dikirim untuk non-GET");
    assert.equal(staleAllowed(headers({ accept: "text/html", "content-length": "120" })), false, "form POST dokumen");
    assert.equal(staleAllowed(headers({ ...RSC_FETCH, "transfer-encoding": "chunked" })), false, "badan chunked tanpa content-length");
    assert.equal(staleAllowed(headers({ accept: "text/html", "transfer-encoding": "chunked" })), false, "PATCH chunked berpura-pura dokumen");
    assert.equal(staleAllowed(headers({ accept: "*/*" })), false, "klien tanpa sec-fetch: ragu berarti segar");
    assert.equal(staleAllowed(headers({})), false, "tanpa petunjuk: ragu berarti segar");
  });

  it("penanda eksplisit route handler memaksa segar walau header terlihat seperti render GET", () => {
    const requests = new FreshRequests();
    const patch = {};   // request PATCH /api/evidence yang memanggil requireFreshMaster() paling awal
    const render = {};  // request render halaman biasa
    requests.require(patch);
    const spoofed = headers({ ...RSC_FETCH }); // klien sengaja memalsukan sec-fetch-* dan tanpa badan-penanda
    assert.equal(staleAllowed(spoofed), true, "header saja memang lolos (itu sebabnya perlu penanda)");
    assert.equal(mayServeStale(spoofed, requests, patch), false, "penanda menang atas header");
    assert.equal(mayServeStale(headers({ accept: "text/html" }), requests, patch), false, "juga untuk accept: text/html");
    assert.equal(mayServeStale(spoofed, requests, render), true, "request lain tidak terpengaruh");
    assert.equal(mayServeStale(spoofed, requests, undefined), false, "request yang tidak dikenal: segar");
    assert.equal(mayServeStale(headers(ACTION), requests, render), false, "header tetap lapis kedua");
  });

  /** Sel dengan keputusan basi yang bisa diubah per request, seperti `master.ts`. */
  function build(options: { bornAt?: (v: { v: string; born?: number }) => number | undefined } = {}) {
    let t = 0;
    let render = true;
    const source = { account: "aktif" };
    const loads: string[] = [];
    const gate: { current: Promise<void> | null } = { current: null };
    const background: Promise<unknown>[] = [];
    let stale = 0;
    const cell = new SwrCell<{ v: string; born?: number }>({
      ttlMs: MASTER_TTL_MS,
      staleMs: MASTER_STALE_MS,
      now: () => t,
      load: async (mode) => {
        loads.push(mode);
        const value = { v: source.account };
        await gate.current;
        return value;
      },
      allowStale: () => render,
      background: (task) => { background.push(task); },
      onStale: () => { stale++; },
      ...options,
    });
    return {
      cell, source, loads, gate, background, staleCount: () => stale,
      at: (ms: number) => { t = ms; },
      as: (kind: "render" | "aksi") => { render = kind === "render"; },
    };
  }

  it("aksi tidak pernah mendapat nilai basi: sesudah TTL selalu menunggu data segar, tanpa tanda basi", async () => {
    const { cell, source, loads, background, at, as, staleCount } = build();
    await cell.read();
    source.account = "nonaktif"; // diubah di instance lain
    as("aksi");
    for (const ms of [20_000, 60_000, 9 * 60_000]) {
      at(ms);
      const expected = source.account;
      assert.equal((await cell.read()).v, expected, `aksi pada ${ms} ms melihat data segar`);
      source.account = `nonaktif-${ms}`;
    }
    assert.equal(staleCount(), 0, "tidak ada penyegaran basi");
    assert.equal(background.length, 0);
    assert.deepEqual(loads, ["cold", "refresh", "refresh", "refresh"]);
  });

  it("aksi yang membaca dua kali dalam satu request tidak menunggu dua kali", async () => {
    const { cell, loads, at, as } = build();
    await cell.read();
    as("aksi");
    at(30_000);
    const [a, b] = await Promise.all([cell.read(), cell.read()]);
    assert.equal(a, b, "satu jawaban yang sama");
    assert.deepEqual(loads, ["cold", "refresh"]);
  });

  it("render mendapat nilai basi paling banyak satu kali per siklus; aksi pada saat itu menunggu data segar", async () => {
    const { cell, source, gate, background, at, as, staleCount } = build();
    await cell.read();
    source.account = "nonaktif";
    at(9 * 60_000);
    const hold = deferred();
    gate.current = hold.promise;

    as("render");
    assert.equal((await cell.read()).v, "aktif", "render pertama: basi");
    as("aksi");
    let action: string | undefined;
    const acting = cell.read().then((x) => { action = x.v; });
    await settle();
    assert.equal(action, undefined, "aksi menunggu penyegaran");
    as("render");
    let render2: string | undefined;
    const rendering = cell.read().then((x) => { render2 = x.v; });
    await settle();
    assert.equal(render2, undefined, "render lain (cakupan lain) juga menunggu");
    hold.release();
    await Promise.all([acting, rendering]);
    assert.equal(action, "nonaktif");
    assert.equal(render2, "nonaktif");
    await background[0];
    assert.equal(staleCount(), 1, "satu kali basi per siklus");
  });

  it("keputusan basi yang asinkron (headers() di Next 15) tetap dipatuhi", async () => {
    let t = 0;
    const source = { account: "aktif" };
    let render = false;
    const cell = new SwrCell<string>({
      ttlMs: 20_000, staleMs: 600_000, now: () => t,
      load: async () => source.account,
      allowStale: async () => render,
    });
    await cell.read();
    source.account = "nonaktif";
    t = 60_000;
    assert.equal(await cell.read(), "nonaktif", "bukan render GET: segar");
    source.account = "lagi";
    t = 120_000;
    render = true;
    assert.equal(await cell.read(), "nonaktif", "render GET: boleh basi");
  });

  it("fallback cadangan saat Google gagal tidak mengecap ulang umur nilai", async () => {
    // Pemuatan penyegaran dijawab dari cadangan yang dibaca pada t=0 (seperti CachingTransport saat Google 429).
    const { cell, loads, at, as } = build({ bornAt: (x) => x.born });
    await cell.read();
    at(20_000);
    as("aksi");
    const fallback = { v: "lama", born: 0 };
    const sameCell = cell as unknown as { options: { load: () => Promise<unknown> } };
    sameCell.options.load = async () => { loads.push("refresh"); return fallback; };
    assert.equal((await cell.read()).v, "lama");
    at(25_000); // cadangan tetap dihitung berumur 25 s: tidak dianggap segar, dicoba lagi
    await cell.read();
    assert.equal(loads.filter((m) => m === "refresh").length, 2, "tanpa pengecapan ulang, baca berikutnya mencoba Google lagi");
    // Sesudah jendela basi cadangan itu ditolak: umur dihitung dari pembacaan aslinya, bukan dari saat dimuat.
    at(MASTER_STALE_MS + 1_000);
    as("render");
    sameCell.options.load = async () => { loads.push("refresh"); throw new Error("google"); };
    await assert.rejects(cell.read(), /google/, "tidak ada nilai lama yang dilayani sesudah staleMs sejak pembacaan asli");
  });

  it("render: fallback cadangan juga tidak memperpanjang jendela basi", async () => {
    const { cell, loads, at, as, background } = build({ bornAt: (x) => x.born });
    await cell.read();
    const sameCell = cell as unknown as { options: { load: () => Promise<unknown> } };
    sameCell.options.load = async () => { loads.push("refresh"); return { v: "lama", born: 0 }; };
    as("render");
    const served: string[] = [];
    for (const ms of [30_000, 5 * 60_000, 9 * 60_000]) {
      at(ms);
      served.push((await cell.read()).v);
      await Promise.all(background);
    }
    assert.deepEqual(served, ["aktif", "lama", "lama"], "render basi dilayani, dan tiap kali mencoba Google lagi");
    at(MASTER_STALE_MS + 1_000);
    sameCell.options.load = async () => { loads.push("refresh"); throw new Error("google"); };
    await assert.rejects(cell.read(), /google/, "±10 menit sejak pembacaan asli, bukan sejak cadangan terakhir dicap");
  });
});

describe("CachingTransport: onServed melaporkan umur data yang dikembalikan", () => {
  it("baca baru = sekarang; cache = umur aslinya; cadangan saat Google gagal = umur aslinya", async () => {
    let t = 1_000;
    const up = new Upstream(sheet());
    const c = new CachingTransport(up, { now: () => t });
    const seen: number[] = [];
    const options = { cacheMs: 10_000, onServed: (at: number) => { seen.push(at); } };
    await c.readRange(A_RANGE, options);
    t = 5_000;
    await c.readRange(A_RANGE, options);
    t = 20_000;
    up.failRead = true;
    await c.readRange(A_RANGE, { cacheMs: 0, onServed: (at: number) => { seen.push(at); } });
    assert.deepEqual(seen, [1_000, 1_000, 1_000], "cadangan tetap berumur pembacaan pertama");
  });
});
