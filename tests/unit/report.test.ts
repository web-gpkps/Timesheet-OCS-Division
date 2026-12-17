import assert from "node:assert/strict";
import { test } from "node:test";
import { dailyGrid, groupDetails, holidaySet, kpiDetails, monthEnd, monthReport, monthStart, networkDays, rangeReport, staffForPeriod, yearGrid } from "../../src/domain/report";
import type { EntryView, Holiday, Person } from "../../src/domain/types";

const people: Person[] = [
  { name: "Agatha", jabatan: "Customer Service Division Head (OCS)", hoursPerDay: 6, role: "head", active: true, hasPin: true, mustChangePin: false, row: 5 },
  { name: "Melisa", jabatan: "Customer Service Analyst", hoursPerDay: 6, role: "admin", active: true, hasPin: true, mustChangePin: false, row: 6 },
];
const holidays: Holiday[] = [
  { date: "2027-01-01", name: "Tahun Baru", kind: "Libur nasional", row: 5 },
  { date: "2027-01-05", name: "Isra Mikraj", kind: "Libur nasional", row: 6 },
];

let n = 0;
function entry(over: Partial<EntryView>): EntryView {
  return {
    id: `e${n++}`, row: 5, date: "2027-01-04", name: "Melisa", activity: "A", description: "d",
    startSecs: 8 * 3600, endSecs: 10 * 3600, hours: 2, status: "Selesai", links: [], note: "",
    startedAt: null, endedAt: null, updatedAt: "", correctionReason: "", source: "timer", continuedFrom: "", progress: [],
    jabatan: "Customer Service Analyst", code: "K01", group: "1. Pengelolaan keluhan & VoC (rutin)",
    kind: "Rencana kerja", running: false, ...over,
  };
}

test("pekerjaan Tertunda yang sudah dilanjutkan tidak dihitung tertunda atau output ganda; jamnya tetap dihitung", () => {
  const first = entry({ id: "p1", status: "Tertunda", hours: 2, superseded: true });
  const last = entry({ id: "p2", status: "Selesai", hours: 3, continuedFrom: "p1" });
  const stillPaused = entry({ id: "q1", status: "Tertunda", hours: 1, description: "lain" });
  const r = rangeReport([first, last, stillPaused], people, new Set(), {}, [], "2027-01-04", "2027-01-04");
  assert.equal(r.delayedCount, 1); // hanya yang benar-benar masih ditunda
  assert.equal(r.doneCount, 1);
  assert.equal(r.total.recorded, 6); // 2 + 3 + 1 jam
  const k = kpiDetails([first, last, stillPaused], people, "2027-01-04", "2027-01-04");
  assert.deepEqual(k.delayed.map((x) => x.id), ["q1"]);
  assert.deepEqual(k.done.map((x) => x.id), ["p2"]);
});

test("Jan 2027 has 19 working days with the two holidays removed (matches the workbook)", () => {
  assert.equal(networkDays("2027-01-01", "2027-01-31", holidaySet(holidays)), 19);
  // Whole of 2027: the workbook's own "Hari kerja efektif 2027" cell is computed from its full holiday list.
  assert.equal(networkDays("2027-01-01", "2027-01-31", new Set()), 21);
});

test("tidak masuk mengurangi acuan jam tanpa menambah output pekerjaan selesai", () => {
  const work = entry({ id: "work", hours: 2 });
  const leave = entry({
    id: "leave", date: "2027-01-05", hours: 6, status: "Selesai", source: "manual",
    group: "0. Tidak bekerja", kind: "Tidak bekerja", description: "Sakit",
  });
  const report = rangeReport([work, leave], [people[1]!], new Set(), {}, [], "2027-01-04", "2027-01-05");
  const details = kpiDetails([work, leave], [people[1]!], "2027-01-04", "2027-01-05");
  assert.equal(report.total.effective, 6);
  assert.equal(report.total.recorded, 2);
  assert.equal(report.doneCount, 1);
  assert.equal(report.people[0]!.done, 1);
  assert.deepEqual(details.done.map((e) => e.id), ["work"]);
});

test("monthly report: hours, leave, planned vs ad hoc, FTE", () => {
  const entries = [
    entry({ hours: 5, endSecs: 13 * 3600 }),
    entry({ date: "2027-01-06", hours: 1, group: "9. Di luar rencana kerja", kind: "Di luar rencana" }),
    entry({ date: "2027-01-07", hours: 6, group: "0. Tidak bekerja", kind: "Tidak bekerja" }),
    entry({ date: "2027-01-08", name: "Agatha", jabatan: "Customer Service Division Head (OCS)", hours: 3, status: "Tertunda" }),
    entry({ date: "2027-02-01", hours: 9 }), // another month
  ];
  const r = monthReport(entries, people, holidaySet(holidays), { "1. Pengelolaan keluhan & VoC (rutin)": 4 }, ["1. Pengelolaan keluhan & VoC (rutin)", "9. Di luar rencana kerja", "0. Tidak bekerja"], "2027-01");
  const melisa = r.people.find((p) => p.name === "Melisa")!;
  assert.equal(melisa.recorded, 6);          // leave excluded
  assert.equal(melisa.effective, 19 * 6 - 6); // leave reduces the month's capacity
  assert.equal(melisa.planned, 5);
  assert.equal(melisa.adhoc, 1);
  assert.equal(r.total.recorded, 9);
  assert.equal(r.delayedCount, 1);
  assert.equal(r.analystHours, 6);
  assert.equal(r.analystFte, 6 / (19 * 6));
  const group1 = r.groups.find((g) => g.group.startsWith("1."))!;
  assert.deepEqual([group1.head, group1.analyst, group1.abk, group1.gap], [3, 5, 4, 1]);
  assert.equal(r.groups.some((g) => g.group.startsWith("0.")), false);
});

test("a running entry (no end yet) is not counted", () => {
  const r = monthReport([entry({ hours: null, endSecs: null, status: "Proses", running: true })], people, new Set(), {}, [], "2027-01");
  assert.equal(r.total.recorded, 0);
});

test("daily grid flags missing workdays, short days and treats leave as filled", () => {
  const entries = [
    entry({ date: "2027-01-04", hours: 6 }),
    entry({ date: "2027-01-06", hours: 2 }),
    entry({ date: "2027-01-07", hours: 6, group: "0. Tidak bekerja", kind: "Tidak bekerja" }),
  ];
  const { days } = dailyGrid(entries, [people[1]!], holidays, "2027-01", "2027-01-08");
  const day = (d: string) => days.find((x) => x.date === d)!;
  assert.deepEqual(day("2027-01-04").missing, []);
  assert.deepEqual(day("2027-01-05").missing, []);          // holiday
  assert.deepEqual(day("2027-01-06").short, ["Melisa"]);
  assert.deepEqual(day("2027-01-07").missing, []);          // leave counts as filled
  assert.deepEqual(day("2027-01-08").missing, ["Melisa"]);  // past workday, nothing
  assert.deepEqual(day("2027-01-11").missing, []);          // future
  assert.equal(day("2027-01-02").isWorkday, false);         // Saturday
});

test("yearly grid averages only months with data", () => {
  const rows = yearGrid([entry({ hours: 10 }), entry({ date: "2027-03-02", hours: 20 })], [people[1]!], 2027);
  assert.equal(rows[0]!.total, 30);
  assert.equal(rows[0]!.average, 15);
  assert.equal(rows[0]!.months[0], 10);
});

test("groupDetails: per kegiatan and per pekerjaan, same rules and totals as the group table", () => {
  const G1 = "1. Pengelolaan keluhan & VoC (rutin)";
  const entries = [
    entry({ activity: "Monitoring", hours: 2, description: "a" }),
    entry({ activity: "Monitoring", date: "2027-01-06", hours: 1.5, description: "b" }),
    entry({ activity: "Eskalasi", name: "Agatha", jabatan: "Customer Service Division Head (OCS)", hours: 3, description: "c" }),
    entry({ activity: "Cuti", hours: 6, group: "0. Tidak bekerja", kind: "Tidak bekerja" }), // not work
    entry({ activity: "Monitoring", hours: null, endSecs: null, status: "Proses", running: true }), // still running
    entry({ activity: "Monitoring", date: "2027-02-01", hours: 9 }), // another month
  ];
  const d = groupDetails(entries, "2027-01-01", "2027-01-31");
  assert.deepEqual(Object.keys(d), [G1]);
  const acts = d[G1]!;
  assert.deepEqual(acts.map((a) => [a.activity, a.head, a.analyst, a.total]), [["Eskalasi", 3, 0, 3], ["Monitoring", 0, 3.5, 3.5]].sort((x, y) => (y[3] as number) - (x[3] as number)));
  assert.deepEqual(acts.find((a) => a.activity === "Monitoring")!.entries.map((e) => e.description), ["a", "b"]);
  // The detail adds up to the group row in the table.
  const r = monthReport(entries, people, new Set(), {}, [G1], "2027-01");
  const g = r.groups[0]!;
  assert.equal(acts.reduce((s, a) => s + a.head, 0), g.head);
  assert.equal(acts.reduce((s, a) => s + a.analyst, 0), g.analyst);
});

const leaver: Person = { name: "Budi", jabatan: "Customer Service Analyst", hoursPerDay: 6, role: "analyst", active: false, hasPin: true, mustChangePin: false, row: 7 };
const everyone = [...people, leaver, { ...leaver, name: "", row: 8 }];

test("R03: staffForPeriod keeps active people and inactive ones who have entries in the period", () => {
  const entries = [
    entry({ name: "Budi", date: "2027-01-06", hours: 4 }),
    entry({ name: "Budi", date: "2027-03-02", hours: 1 }),
  ];
  const january = staffForPeriod(everyone, entries, "2027-01");
  assert.deepEqual(january.map((p) => [p.name, p.inactive]), [["Agatha", false], ["Melisa", false], ["Budi", true]]);
  // A month where the leaver recorded nothing: they drop out of that month's report.
  assert.deepEqual(staffForPeriod(everyone, entries, "2027-02").map((p) => p.name), ["Agatha", "Melisa"]);
  // A year period matches any month in it; another year does not.
  assert.deepEqual(staffForPeriod(everyone, entries, "2027").map((p) => p.name), ["Agatha", "Melisa", "Budi"]);
  assert.deepEqual(staffForPeriod(everyone, entries, "2026").map((p) => p.name), ["Agatha", "Melisa"]);
});

test("R03: the result feeds the report functions directly, so the leaver's hours are counted", () => {
  const entries = [entry({ name: "Budi", date: "2027-01-06", hours: 4 })];
  const staff = staffForPeriod(everyone, entries, "2027-01");
  const r = monthReport(entries, staff, new Set(), {}, [], "2027-01");
  assert.equal(r.people.find((p) => p.name === "Budi")?.recorded, 4);
  assert.equal(r.total.recorded, 4);
  assert.equal(yearGrid(entries, staff, 2027).find((p) => p.name === "Budi")?.total, 4);
});

test("R03: dailyGrid can skip 'missing' for inactive people without changing the default", () => {
  const entries = [entry({ name: "Budi", date: "2027-01-04", hours: 6 })];
  const staff = staffForPeriod(everyone, entries, "2027-01");
  const old = dailyGrid(entries, staff, [], "2027-01", "2027-01-08");
  assert.deepEqual(old.days.find((d) => d.date === "2027-01-05")!.missing, ["Agatha", "Melisa", "Budi"]);
  const skip = new Set(staff.filter((p) => p.inactive).map((p) => p.name));
  const next = dailyGrid(entries, staff, [], "2027-01", "2027-01-08", { skipMissing: skip });
  assert.deepEqual(next.days.find((d) => d.date === "2027-01-05")!.missing, ["Agatha", "Melisa"]);
  // Hours still count for the leaver.
  assert.equal(next.totals.Budi, 6);
});

test("kpiDetails: daftar di balik kartu cocok dengan angka kartu (jumlah baris dan jam)", () => {
  const entries = [
    entry({ hours: 5, endSecs: 13 * 3600 }),
    entry({ date: "2027-01-06", hours: 1, group: "9. Di luar rencana kerja", kind: "Di luar rencana" }),
    entry({ date: "2027-01-07", hours: 6, group: "0. Tidak bekerja", kind: "Tidak bekerja" }),
    entry({ date: "2027-01-08", name: "Agatha", jabatan: "Customer Service Division Head (OCS)", hours: 3, status: "Tertunda", note: "menunggu IT" }),
    entry({ date: "2027-02-01", hours: 9 }), // bulan lain
  ];
  const groups = ["1. Pengelolaan keluhan & VoC (rutin)", "9. Di luar rencana kerja", "0. Tidak bekerja"];
  const r = monthReport(entries, people, holidaySet(holidays), {}, groups, "2027-01");
  const d = kpiDetails(entries, people, monthStart("2027-01"), monthEnd("2027-01"));
  const sum = (rows: { hours: number | null }[]) => rows.reduce((s, x) => s + (x.hours ?? 0), 0);
  assert.equal(sum(d.plan), r.total.planned);
  assert.equal(sum(d.adhoc), r.total.adhoc);
  assert.equal(d.done.length, r.doneCount);
  assert.equal(d.delayed.length, r.delayedCount);
  assert.equal(d.delayed[0]!.note, "menunggu IT");
  assert.equal(sum(d.analyst), r.analystHours);
});
