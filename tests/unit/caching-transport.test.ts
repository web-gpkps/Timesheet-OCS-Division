import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CachingTransport } from "../../src/sheets/caching-transport";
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

  it("penulisan membuang cache", async () => {
    const fake = new Fake();
    const c = new CachingTransport(fake);
    assert.deepEqual(await c.readRange("x", { cacheMs: 60_000 }), [["a"]]);
    await c.writeRanges([]);
    assert.deepEqual(await c.readRange("x", { cacheMs: 60_000 }), [["b"]]);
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
