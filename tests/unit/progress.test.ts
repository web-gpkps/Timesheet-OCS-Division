import assert from "node:assert/strict";
import { test } from "node:test";
import {
  latestProgress,
  MAX_PROGRESS_TEXT,
  parseProgress,
  serializeProgress,
  stampAt,
  uniqueStamp,
  validateProgress,
  type ProgressUpdate,
} from "../../src/domain/progress";

const list: ProgressUpdate[] = [
  { at: "2026-12-07 09:05:10", pct: 20, text: "Mulai cek laporan", links: [] },
  { at: "2026-12-07 10:15:32", pct: 60, text: "8 dari 14 laporan | 2 dieskalasi", links: ["https://drive.google.com/file/d/a/view", "https://example.com/b"] },
];

test("update progress bolak-balik lewat teks sel tanpa kehilangan isi", () => {
  const cell = serializeProgress(list);
  assert.equal(cell.split("\n").length, 2);
  assert.deepEqual(parseProgress(cell), list);
});

test("baris yang rusak atau persen di luar 0-100 dilewati, sisanya tetap terbaca", () => {
  const cell = ["sembarang", "2026-12-07 09:05:10 | 140% | kelebihan", "2026-12-07 09:10:00 | 30% | sah"].join("\n");
  assert.deepEqual(parseProgress(cell), [{ at: "2026-12-07 09:10:00", pct: 30, text: "sah", links: [] }]);
  assert.deepEqual(parseProgress(""), []);
});

test("persen terakhir adalah update paling akhir", () => {
  assert.equal(latestProgress(list)?.pct, 60);
  assert.equal(latestProgress([]), null);
});

test("validasi: teks wajib, persen 0-100, baris baru dirapikan jadi satu baris", () => {
  assert.equal(validateProgress({ text: "  ", pct: 10 }).ok, false);
  assert.equal(validateProgress({ text: "x", pct: 101 }).ok, false);
  assert.equal(validateProgress({ text: "x", pct: -1 }).ok, false);
  assert.equal(validateProgress({ text: "x".repeat(MAX_PROGRESS_TEXT + 1), pct: 10 }).ok, false);
  assert.equal(validateProgress("bukan objek").ok, false);
  const ok = validateProgress({ text: "baris satu\nbaris dua", pct: 40.4 });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.deepEqual(ok.value, { text: "baris satu baris dua", pct: 40 });
});

test("stempel waktu memakai WIB dan tidak kembar di detik yang sama", () => {
  // 2026-12-07 03:15:32 UTC = 10:15:32 WIB
  const epoch = Date.UTC(2026, 11, 7, 3, 15, 32);
  assert.equal(stampAt(epoch), "2026-12-07 10:15:32");
  const first = uniqueStamp(epoch, []);
  const second = uniqueStamp(epoch, [{ at: first, pct: 0, text: "a", links: [] }]);
  assert.notEqual(first, second);
  assert.equal(second, "2026-12-07 10:15:33");
});

test("evidence ikut tersimpan di baris dan terbaca kembali, termasuk teks yang memuat garis tegak", () => {
  const cell = serializeProgress(list);
  assert.ok(cell.split("\n")[1]!.endsWith(" : https://drive.google.com/file/d/a/view https://example.com/b"));
  // format lama tetap terbaca
  const old = parseProgress("2026-12-07 09:00:00 | 10% | lama | bukti: https://example.com/x");
  assert.deepEqual(old[0]!.links, ["https://example.com/x"]);
  assert.equal(old[0]!.text, "lama");
  const back = parseProgress(cell);
  assert.equal(back[1]!.text, "8 dari 14 laporan | 2 dieskalasi");
  assert.equal(back[1]!.links.length, 2);
  assert.deepEqual(back[0]!.links, []);
});

test("teks pegawai tidak bisa menyamar sebagai bagian evidence", () => {
  const cell = serializeProgress([{ at: "2026-12-07 09:00:00", pct: 10, text: "a | bukti: https://jahat.example", links: [] }]);
  const [u] = parseProgress(cell);
  assert.deepEqual(u!.links, []);
  assert.equal(u!.text, "a / bukti: https://jahat.example");
  const [v] = parseProgress(serializeProgress([{ at: "2026-12-07 09:00:00", pct: 10, text: "a : https://jahat.example", links: [] }]));
  assert.deepEqual(v!.links, []);
});
