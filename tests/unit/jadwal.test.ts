import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  agendaWindows,
  monthEnd,
  dueLabel,
  monthlySeriesIds,
  ownedBy,
  routinePeriod,
  routinesFor,
  weekRange,
  type Agenda,
} from "../../src/domain/jadwal";
import type { Activity } from "../../src/domain/types";
import { weekdayOf } from "../../src/lib/time";

const base: Agenda = {
  id: "x", start: "2027-04-14", due: "2027-04-14", code: "K01", title: "t", bab: "", sub: "", output: "",
  pic: "", owners: "Analyst", status: "Belum", doneDate: "", link: "", note: "", reminder: "H-2,H-1,H", source: "", row: 2,
};
const ag = (id: string, o: Partial<Agenda>): Agenda => ({ ...base, id, ...o });

test("ownedBy memetakan kata kunci peran dan nama", () => {
  const head = { name: "Agatha Tri Daryanti", jabatan: "Customer Service Division Head (OCS)" };
  const analyst = { name: "Safitri", jabatan: "Customer Service Analyst" };
  assert.equal(ownedBy({ owners: "Division Head" }, head), true);
  assert.equal(ownedBy({ owners: "Division Head" }, analyst), false);
  assert.equal(ownedBy({ owners: "Division Head; Analyst" }, analyst), true);
  assert.equal(ownedBy({ owners: "safitri" }, analyst), true);
  assert.equal(ownedBy({ owners: "Safitri" }, head), false);
  assert.equal(ownedBy({ owners: "" }, head), false);
});

test("weekRange: Senin sampai Minggu", () => {
  assert.deepEqual(weekRange("2027-04-14"), { start: "2027-04-12", end: "2027-04-18" }); // Rabu
  assert.deepEqual(weekRange("2027-04-18"), { start: "2027-04-12", end: "2027-04-18" }); // Minggu
  assert.deepEqual(weekRange("2027-04-12"), { start: "2027-04-12", end: "2027-04-18" }); // Senin
});

test("agendaWindows menempatkan agenda pada jendela yang benar", () => {
  const today = "2027-04-14";
  const list = [
    ag("hari", { start: today, due: today }),
    ag("mulai-hari-ini", { start: today, due: "2027-04-30" }),
    ag("berjalan", { start: "2027-04-01", due: "2027-04-30", status: "Berjalan" }),
    ag("minggu", { start: "2027-04-16", due: "2027-04-16" }),
    ag("periode-minggu-ini", { start: "2027-04-12", due: "2027-04-16" }),
    ag("mendatang", { start: "2027-04-20", due: "2027-04-20" }),
    ag("jauh", { start: "2027-07-12", due: "2027-07-23" }),
    ag("lewat", { start: "2027-04-05", due: "2027-04-05" }),
    ag("selesai", { start: today, due: today, status: "Selesai" }),
    ag("batal", { start: today, due: today, status: "Batal" }),
    ag("tunda-lewat", { start: "2027-04-02", due: "2027-04-02", status: "Tunda" }),
  ];
  const w = agendaWindows(list, today);
  assert.deepEqual(w.hariIni.map((a) => a.id), ["hari", "berjalan", "mulai-hari-ini"]);
  assert.deepEqual(w.mingguIni.map((a) => a.id), ["periode-minggu-ini", "minggu"]);
  assert.deepEqual(w.bulanIni.map((a) => a.id), ["mendatang"]);
  assert.deepEqual(w.mendatang.map((a) => a.id), ["jauh"]);
  assert.deepEqual(w.terlambat.map((a) => a.id), ["tunda-lewat", "lewat"]);
});

test("agenda berperiode yang belum dimulai muncul sekali, di jendela bulan mulainya", () => {
  const w = agendaWindows([ag("p", { start: "2027-04-26", due: "2027-05-07" })], "2027-04-14");
  assert.equal(w.bulanIni.length, 1);
  assert.equal(w.mingguIni.length + w.hariIni.length + w.terlambat.length + w.mendatang.length, 0);
  const next = agendaWindows([ag("p", { start: "2027-05-03", due: "2027-05-07" })], "2027-04-14");
  assert.equal(next.mendatang.length, 1);
});

test("monthEnd dan tidak ada agenda terbuka yang hilang atau dobel", () => {
  assert.equal(monthEnd("2027-02-10"), "2027-02-28");
  assert.equal(monthEnd("2028-02-01"), "2028-02-29");
  assert.equal(monthEnd("2027-12-31"), "2027-12-31");
  const list = [
    ag("a", { start: "2027-04-30", due: "2027-04-30" }),
    ag("b", { start: "2027-05-01", due: "2027-05-01" }),
    ag("c", { start: "2027-12-27", due: "2027-12-27" }),
    ag("d", { start: "2027-04-14", due: "2027-05-03" }),
  ];
  const w = agendaWindows(list, "2027-04-14");
  const all = [...w.terlambat, ...w.hariIni, ...w.mingguIni, ...w.bulanIni, ...w.mendatang].map((x) => x.id).sort();
  assert.deepEqual(all, ["a", "b", "c", "d"]);
  assert.deepEqual(w.bulanIni.map((x) => x.id), ["a"]);
  assert.deepEqual(w.mendatang.map((x) => x.id), ["b", "c"]);
});

test("routinesFor menyembunyikan rutin Div. Head dari Analyst", () => {
  const acts: Activity[] = [
    { name: "Monitoring ONECLICK (harian)", code: "K01", group: "1. Pengelolaan keluhan & VoC (rutin)", description: "d", frequency: "Harian", row: 5 },
    { name: "Supervisi & review output (Div Head)", code: "K44", group: "8. Manajemen unit (Div. Head)", description: "d", frequency: "Harian", row: 6 },
    { name: "Update rekap", code: "K03", group: "1. Pengelolaan keluhan & VoC (rutin)", description: "d", frequency: "Mingguan", row: 7 },
    { name: "Laporan CX bulanan", code: "K28", group: "5. Strategi", description: "d", frequency: "Berkala", row: 8 },
  ];
  assert.deepEqual(routinesFor({ name: "Safitri", jabatan: "Customer Service Analyst" }, acts).map((r) => r.code), ["K01", "K03"]);
  assert.deepEqual(routinesFor({ name: "Agatha", jabatan: "Customer Service Division Head" }, acts).map((r) => r.code), ["K01", "K44", "K03"]);
});

test("dueLabel", () => {
  assert.equal(dueLabel("2027-04-14", "2027-04-14"), "Hari ini");
  assert.equal(dueLabel("2027-04-15", "2027-04-14"), "Besok");
  assert.equal(dueLabel("2027-04-20", "2027-04-14"), "6 hari lagi");
  assert.equal(dueLabel("2027-04-12", "2027-04-14"), "Lewat 2 hari");
});

// Data sanity: hanya bila berkas fixture lokal ada (tidak ikut git).
const fixture = join(process.cwd(), "src", "fixtures", "jadwal-fixture.json");
test("fixture jadwal-2027: ID unik, tenggat satu tanggal jatuh di hari kerja, kode terisi", { skip: !existsSync(fixture) }, () => {
  const { rows } = JSON.parse(readFileSync(fixture, "utf-8")) as { rows: string[][] };
  const master = JSON.parse(readFileSync(join(process.cwd(), "src", "fixtures", "master-fixture.json"), "utf-8")) as {
    libur: string[][];
    kegiatan: string[][];
  };
  const holidays = new Set(master.libur.map((l) => String(l[0]).slice(0, 10)));
  const codes = new Set(master.kegiatan.map((k) => k[1]));
  assert.equal(new Set(rows.map((r) => r[0])).size, rows.length);
  for (const r of rows) {
    const [id, start, due, code, title, , , , , owners] = r as [string, string, string, string, string, string, string, string, string, string];
    assert.ok(start <= due, `${id}: mulai setelah tenggat`);
    assert.ok(codes.has(code), `${id}: kode ${code} tidak ada di Kegiatan`);
    assert.ok(title && owners, `${id}: judul/penanggung jawab kosong`);
    for (const d of start === due ? [due] : [start, due]) {
      assert.ok(weekdayOf(d) !== 0 && weekdayOf(d) !== 6 && !holidays.has(d), `${id}: ${d} bukan hari kerja`);
    }
  }
  assert.equal(rows.filter((r) => r[4]!.startsWith("Forum CX")).length, 12);
  assert.ok(rows.filter((r) => r[4]!.startsWith("KPI")).length >= 6);
});

test("monthlySeriesIds: hanya rangkaian bulanan berurutan (>= 6 bulan) yang dikenali", () => {
  const monthly = Array.from({ length: 12 }, (_, i) => ag(`m${i}`, { code: "K12", title: "Rekap SLA", due: `2027-${String(i + 1).padStart(2, "0")}-05` }));
  const quarterly = ["2027-01-20", "2027-04-20", "2027-07-20", "2027-10-20"].map((d, i) => ag(`q${i}`, { code: "K30", title: "Laporan triwulan", due: d }));
  const semester = ["2027-03-30", "2027-09-30"].map((d, i) => ag(`s${i}`, { code: "K36", title: "Refresher", due: d }));
  const five = Array.from({ length: 5 }, (_, i) => ag(`f${i}`, { code: "K37", title: "Lima bulan", due: `2027-0${i + 1}-10` }));
  // Dua baris di bulan yang sama dengan kode/judul berbeda tidak ikut terhitung.
  const ids = monthlySeriesIds([...monthly, ...quarterly, ...semester, ...five]);
  assert.deepEqual([...ids].sort(), monthly.map((a) => a.id).sort());
});

test("agenda Selesai: rangkaian bulanan tetap tampil di jendelanya selama bulan itu, yang lain hanya di menu Selesai", () => {
  const today = "2027-04-14"; // Rabu; pekan 12-18 Apr
  const list = [
    { ...ag("seri-lalu", { start: "2027-04-05", due: "2027-04-05", status: "Selesai" }), series: true },
    { ...ag("seri-pekan", { start: "2027-04-16", due: "2027-04-16", status: "Selesai" }), series: true },
    { ...ag("seri-hari", { start: today, due: today, status: "Selesai" }), series: true },
    { ...ag("seri-bulan-lalu", { start: "2027-03-05", due: "2027-03-05", status: "Selesai" }), series: true },
    ag("biasa", { start: today, due: today, status: "Selesai" }),
    { ...ag("seri-buka", { start: "2027-04-28", due: "2027-04-28" }), series: true },
  ];
  const w = agendaWindows(list, today);
  assert.deepEqual(w.hariIni.map((a) => a.id), ["seri-hari"]);
  assert.deepEqual(w.mingguIni.map((a) => a.id), ["seri-pekan"]);
  assert.deepEqual(w.bulanIni.map((a) => a.id), ["seri-buka", "seri-lalu"]);
  assert.equal(w.terlambat.length, 0, "yang Selesai tidak pernah Overdue");
});

test("agendaWindows: yang terbuka lebih dulu, yang selesai di bawah; Overdue terpisah dan tidak hilang", () => {
  const today = "2027-04-14";
  const list = [
    { ...ag("a-selesai", { start: today, due: today, status: "Selesai" }), series: true },
    ag("b-buka", { start: today, due: today }),
    ag("c-lewat", { start: "2027-04-01", due: "2027-04-01" }),
  ];
  const w = agendaWindows(list, today);
  assert.deepEqual(w.hariIni.map((a) => a.id), ["b-buka", "a-selesai"]);
  assert.deepEqual(w.terlambat.map((a) => a.id), ["c-lewat"]);
});

test("routinePeriod: tanggal untuk Harian, Senin pekan itu untuk Mingguan", () => {
  assert.equal(routinePeriod("Harian", "2027-04-14"), "2027-04-14");
  assert.equal(routinePeriod("Mingguan", "2027-04-14"), "2027-04-12");
  assert.equal(routinePeriod("Mingguan", "2027-04-18"), "2027-04-12");
  assert.equal(routinePeriod("Mingguan", "2027-04-19"), "2027-04-19");
});

test("fixture jadwal-2027: tepat 11 rangkaian bulanan (12 baris) dikenali; triwulan/semester/tahunan tidak", { skip: !existsSync(fixture) }, () => {
  const rows = (JSON.parse(readFileSync(fixture, "utf-8")) as { rows: string[][] }).rows;
  const list = rows.map((r) => ag(r[0]!, { start: r[1]!, due: r[2]!, code: r[3]!, title: r[4]! }));
  const ids = monthlySeriesIds(list);
  assert.equal(ids.size, 11 * 12);
  const titles = new Set(list.filter((a) => ids.has(a.id)).map((a) => `${a.code}|${a.title}`));
  assert.equal(titles.size, 11);
});
