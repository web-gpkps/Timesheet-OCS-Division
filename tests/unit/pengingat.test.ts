import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/* eslint-disable @typescript-eslint/no-explicit-any */
const mod: { exports: any } = { exports: {} };
new Function("module", "exports", readFileSync(join(process.cwd(), "scripts", "apps-script", "Pengingat.gs"), "utf-8"))(mod, mod.exports);
const m = mod.exports;

const hol: Record<string, string> = { "2027-03-08": "Nyepi", "2027-03-09": "cuti", "2027-03-10": "Idul Fitri" };
const analyst = { name: "Safitri", jabatan: "Customer Service Analyst" };
const head = { name: "Agatha", jabatan: "Customer Service Division Head" };
const ag = (o: object) => ({ id: "a", start: "2027-03-31", due: "2027-03-31", title: "T", sub: "S", owners: "Analyst", status: "Belum", reminder: "H-2,H-1,H", ...o });
const keg = [
  { name: "Rutin A", code: "K03", group: "1. X", description: "d", frequency: "Mingguan" },
  { name: "Rutin Head", code: "K45", group: "8. Manajemen unit (Div. Head)", description: "d", frequency: "Mingguan" },
  { name: "Harian", code: "K01", group: "1. X", description: "d", frequency: "Harian" },
];

test("hari kerja dihitung dengan akhir pekan dan libur", () => {
  assert.equal(m.workdaysBefore_("2027-03-12", 2, hol), "2027-03-05"); // libur 8-10 Mar dilompati
  assert.equal(m.workdaysBefore_("2027-03-31", 0, hol), "2027-03-31");
  assert.equal(m.workdaysBefore_("2027-03-31", 1, hol), "2027-03-30");
  assert.equal(m.workdaysBefore_("2027-04-05", 1, hol), "2027-04-02"); // Senin -> Jumat
  assert.equal(m.nextWorkday_("2027-03-08", hol), "2027-03-11");
});

test("agenda satu tanggal: H-2, H-1, dan hari-H, masing-masing sekali", () => {
  const days = ["2027-03-26", "2027-03-29", "2027-03-30", "2027-03-31", "2027-04-01"];
  const hit = days.map((d) => m.remindersFor_([ag({})], analyst, d, hol, keg).offsets.map((o: any) => o.offset));
  assert.deepEqual(hit, [[], [2], [1], [0], []]);
});

test("agenda berperiode: sekali pada hari kerja pertama periode", () => {
  const p = ag({ start: "2027-03-08", due: "2027-04-02", reminder: "Sekali" });
  const first = m.remindersFor_([p], analyst, "2027-03-11", hol, keg); // 8-10 Mar libur
  assert.equal(first.sekali.length, 1);
  for (const d of ["2027-03-12", "2027-03-15", "2027-04-01", "2027-04-02"]) {
    const r = m.remindersFor_([p], analyst, d, hol, keg);
    assert.equal(r.sekali.length + r.offsets.length, 0, d);
  }
});

test("rutin mingguan: sekali pada hari kerja pertama pekan; rutin Div. Head hanya untuk Head", () => {
  const monday = m.remindersFor_([], analyst, "2027-03-29", hol, keg);
  assert.deepEqual(monday.rutin.map((k: any) => k.code), ["K03"]);
  assert.equal(m.remindersFor_([], analyst, "2027-03-30", hol, keg).rutin.length, 0);
  assert.deepEqual(m.remindersFor_([], head, "2027-03-29", hol, keg).rutin.map((k: any) => k.code), ["K03", "K45"]);
  // Pekan 8-12 Mar: Senin-Rabu libur, jadi hari kerja pertama = Kamis 11 Mar
  assert.equal(m.remindersFor_([], analyst, "2027-03-11", hol, keg).rutin.length, 1);
  assert.equal(m.remindersFor_([], analyst, "2027-03-12", hol, keg).rutin.length, 0);
});

test("tidak ada email di akhir pekan/libur, untuk Selesai/Batal, '-' atau agenda orang lain", () => {
  assert.equal(m.remindersFor_([ag({ due: "2027-03-08" })], analyst, "2027-03-06", hol, keg).offsets.length, 0);
  for (const status of ["Selesai", "Batal"]) {
    assert.equal(m.remindersFor_([ag({ status })], analyst, "2027-03-31", hol, keg).offsets.length, 0);
  }
  assert.equal(m.remindersFor_([ag({ reminder: "-" })], analyst, "2027-03-31", hol, keg).offsets.length, 0);
  assert.equal(m.remindersFor_([ag({ owners: "Division Head" })], analyst, "2027-03-31", hol, keg).offsets.length, 0);
  assert.equal(m.remindersFor_([ag({ owners: "Division Head" })], head, "2027-03-31", hol, keg).offsets.length, 1);
  assert.equal(m.remindersFor_([ag({ owners: "safitri" })], analyst, "2027-03-31", hol, keg).offsets.length, 1);
});

test("ringkasan email memuat judul, tenggat, dan nihil bila tidak ada pengingat", () => {
  const rem = m.remindersFor_([ag({ title: "Laporan X" })], analyst, "2027-03-31", hol, keg);
  const digest = m.buildDigest_(analyst, rem, "2027-03-31", "https://contoh.test");
  assert.ok(digest.subject.includes("Rabu, 31 Maret 2027"));
  assert.ok(digest.text.includes("HARI INI (H)") && digest.text.includes("Laporan X"));
  assert.ok(digest.html.includes("Laporan X"));
  assert.equal(m.buildDigest_(analyst, { offsets: [], sekali: [], rutin: [] }, "2027-03-31", "u"), null);
});

test("judul agenda di HTML di-escape", () => {
  const rem = m.remindersFor_([ag({ title: "<b>x</b> & y" })], analyst, "2027-03-31", hol, keg);
  const digest = m.buildDigest_(analyst, rem, "2027-03-31", "https://contoh.test");
  assert.ok(!digest.html.includes("<b>x</b> & y"));
  assert.ok(digest.html.includes("&lt;b&gt;x&lt;/b&gt; &amp; y"));
});
