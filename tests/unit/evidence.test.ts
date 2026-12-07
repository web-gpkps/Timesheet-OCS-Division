import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkEvidenceLink,
  evidenceFileName,
  linkCellError,
  MAX_LINK_CELL,
  MAX_LINKS_PER_ENTRY,
  matchesEvidenceSignature,
  safeUrl,
  splitLinks,
  validateEvidenceMetadata,
  viewOnlyLink,
} from "../../src/domain/evidence-file";
import { MemorySheetsTransport } from "../../src/sheets/memory-transport";
import { parseRange } from "../../src/sheets/transport";

const bytes = (...b: number[]) => Uint8Array.from(b);

test("file kinds and extensions are enforced", () => {
  assert.equal(validateEvidenceMetadata({ name: "a.png", type: "image/png", size: 10 }, "photo"), null);
  assert.equal(validateEvidenceMetadata({ name: "a.xlsx", type: "", size: 10 }, "document"), null);
  assert.equal(validateEvidenceMetadata({ name: "a.pptx", type: "", size: 10 }, "document"), null);
  assert.ok(validateEvidenceMetadata({ name: "a.exe", type: "", size: 10 }, "document"));
  assert.ok(validateEvidenceMetadata({ name: "a.pdf", type: "", size: 10 }, "photo"));
  assert.ok(validateEvidenceMetadata({ name: "a.pdf", type: "application/pdf", size: 0 }, "document"));
  assert.ok(validateEvidenceMetadata({ name: "a.pdf", type: "application/pdf", size: 101 * 1024 * 1024 }, "document"));
});

test("content signatures stop renamed files", () => {
  assert.equal(matchesEvidenceSignature(bytes(0x25, 0x50, 0x44, 0x46, 0x2d), "pdf"), true);
  assert.equal(matchesEvidenceSignature(new TextEncoder().encode("<html>"), "pdf"), false);
  assert.equal(matchesEvidenceSignature(bytes(0xff, 0xd8, 0xff, 0xe0), "jpg"), true);
  const zip = (marker: string) => {
    const head = bytes(0x50, 0x4b, 0x03, 0x04);
    const body = new TextEncoder().encode(`[Content_Types].xml ${marker}`);
    const out = new Uint8Array(head.length + body.length);
    out.set(head); out.set(body, head.length);
    return out;
  };
  assert.equal(matchesEvidenceSignature(zip("xl/workbook.xml"), "xlsx"), true);
  assert.equal(matchesEvidenceSignature(zip("ppt/presentation.xml"), "pptx"), true);
  assert.equal(matchesEvidenceSignature(zip("word/document.xml"), "xlsx"), false);
  assert.equal(matchesEvidenceSignature(bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1), "xls"), true);
});

test("only http(s) links are kept, one per line", () => {
  assert.equal(safeUrl("javascript:alert(1)"), null);
  assert.equal(safeUrl("https://drive.google.com/file/d/abc/view"), "https://drive.google.com/file/d/abc/view");
  assert.deepEqual(splitLinks("https://a.example/x\nftp://bad\n\nhttps://b.example/y"), ["https://a.example/x", "https://b.example/y"]);
  assert.equal(viewOnlyLink("https://drive.google.com/file/d/abc/edit?usp=sharing"), "https://drive.google.com/file/d/abc/view");
});

test("Drive file names are safe and recognisable", () => {
  const name = evidenceFileName("Laporan ../Q1 final.pdf", { date: "2027-01-04", person: "Melisa Zahara", activity: "Monitoring ONECLICK (harian)" });
  assert.match(name, /^2027-01-04_Melisa-Zahara_Monitoring-ONECLICK-harian_/);
  assert.ok(name.endsWith(".pdf"));
  assert.ok(!name.includes("/") && !name.includes(".."));
});

test("A1 ranges parse, including open-ended ones", () => {
  assert.deepEqual(parseRange("'Input Harian'!A5:U3004"), { tab: "Input Harian", startCol: 1, startRow: 5, endCol: 21, endRow: 3004 });
  assert.equal(parseRange("Log!A2:E").endRow, Infinity);
});

test("memory sheet writes only the cells it is given and trims blanks on read", async () => {
  const t = new MemorySheetsTransport({ "Input Harian": [[], [], [], ["h"]] });
  await t.writeRanges([
    { range: "'Input Harian'!A5:F5", values: [[46391, "Melisa", "Kegiatan", "Uraian", 0.3333, ""]] },
    { range: "'Input Harian'!H5:J5", values: [["Proses", "", ""]] },
  ]);
  assert.deepEqual(await t.readRange("'Input Harian'!A5:U3004"), [[46391, "Melisa", "Kegiatan", "Uraian", 0.3333, "", "", "Proses"]]);
  await t.clearRanges(["'Input Harian'!A5:F5", "'Input Harian'!H5:J5"]);
  assert.deepEqual(await t.readRange("'Input Harian'!A5:U3004"), []);
  await t.appendRows("Log", [["a"], ["b"]]);
  assert.deepEqual(await t.readRange("Log!A1:A"), [["a"], ["b"]]);
});

test("R19: a link over 2000 characters is refused as a link error, never cut short", () => {
  const base = "https://example.com/";
  const exact = base + "a".repeat(2000 - base.length);
  const ok = checkEvidenceLink(exact);
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.value, exact);
  const tooLong = checkEvidenceLink(exact + "a");
  assert.equal(tooLong.ok, false);
  if (!tooLong.ok) assert.match(tooLong.error, /2000/);
  assert.equal(checkEvidenceLink("ftp://example.com/x").ok, false);
  assert.equal(checkEvidenceLink("bukan link").ok, false);
  const padded = checkEvidenceLink("  https://example.com/a  ");
  assert.equal(padded.ok && padded.value, "https://example.com/a");
});

test("S1-01: the length limit applies to the stored (percent-encoded) link, not to what was typed", () => {
  const typed = "https://example.com/" + "é".repeat(1900);
  assert.ok(typed.length <= 2000);
  const checked = checkEvidenceLink(typed);
  assert.equal(checked.ok, false);
  if (!checked.ok) assert.match(checked.error, /2000/);
  const short = checkEvidenceLink("https://example.com/é");
  assert.equal(short.ok && short.value, "https://example.com/%C3%A9");
});

test("S1-01: an entry's evidence cell stays under the Sheets cell limit", () => {
  const link = (i: number) => `https://example.com/${i}`;
  const nineteen = Array.from({ length: MAX_LINKS_PER_ENTRY - 1 }, (_, i) => link(i));
  assert.equal(linkCellError(nineteen, link(99)), null);
  const twenty = [...nineteen, link(19)];
  assert.match(linkCellError(twenty, link(99)) ?? "", /20/);
  assert.equal(linkCellError(twenty, link(3)), null, "a link already there is not a new one");
  const huge = ["https://example.com/" + "a".repeat(MAX_LINK_CELL)];
  assert.match(linkCellError(huge, link(1)) ?? "", /penuh/);
  const longest = "https://example.com/" + "a".repeat(2000 - 20);
  const fullCell = Array.from({ length: MAX_LINKS_PER_ENTRY }, () => longest).join("\n");
  assert.ok(fullCell.length <= MAX_LINK_CELL, "20 links of maximum length fit the cell");
});
