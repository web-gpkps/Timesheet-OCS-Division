import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { creditOverlap } from "../../src/domain/overlap";

const h = (n: number) => n * 3600;
const e = (id: string, start: number, end: number | null, name = "Melisa Zahara", date = "2026-12-09") => ({
  id,
  name,
  date,
  startSecs: h(start),
  endSecs: end === null ? null : h(end),
  hours: end === null ? null : end - start,
});

describe("creditOverlap", () => {
  it("tidak mengubah pekerjaan yang tidak tumpang tindih", () => {
    assert.equal(creditOverlap([e("a", 8, 9), e("b", 9, 10)]).size, 0);
  });

  it("membagi rata potongan yang tumpang tindih sehingga totalnya sama dengan waktu nyata", () => {
    // a 08-10, b 09-11: 09-10 dipakai berdua. a = 1 + 0.5, b = 0.5 + 1; total 3 jam (waktu nyata 08-11).
    const c = creditOverlap([e("a", 8, 10), e("b", 9, 11)]);
    assert.equal(c.get("a"), 1.5);
    assert.equal(c.get("b"), 1.5);
  });

  it("pekerjaan yang seluruhnya di dalam pekerjaan lain", () => {
    // a 08-12, b 09-11: b = 1 jam (2 jam / 2), a = 1 + 1 + 1 = 3 jam; total 4 jam.
    const c = creditOverlap([e("a", 8, 12), e("b", 9, 11)]);
    assert.equal(c.get("b"), 1);
    assert.equal(c.get("a"), 3);
  });

  it("orang atau hari berbeda tidak saling memengaruhi; yang masih berjalan diabaikan", () => {
    const c = creditOverlap([
      e("a", 8, 10),
      e("b", 8, 10, "Safitri"),
      e("c", 8, 10, "Melisa Zahara", "2026-12-10"),
      e("d", 9, null),
    ]);
    assert.equal(c.size, 0);
  });

  it("jam istirahat tidak dikreditkan pada pekerjaan yang tumpang tindih", () => {
    // Rabu: a dan b sama-sama 11-14. Istirahat 12-13 tidak dihitung, sisa 2 jam dibagi dua.
    const c = creditOverlap([e("a", 11, 14), e("b", 11, 14)]);
    assert.equal(c.get("a"), 1);
    assert.equal(c.get("b"), 1);
  });
});
