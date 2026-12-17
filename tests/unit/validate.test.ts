import assert from "node:assert/strict";
import { test } from "node:test";
import { isManager, visiblePeople } from "../../src/domain/access";
import type { Activity, Person, SessionUser } from "../../src/domain/types";
import { checkActivityFields, checkHolidayFields, checkPersonFields, activityInUse } from "../../src/domain/admin-rules";
import { checkEntryTiming, findClash, findRunning } from "../../src/domain/entry-rules";
import { intervalsOverlap, validateEntry, validateFinish, validateStart, validateTodo } from "../../src/domain/validate";
import { canPauseWithoutNote } from "../../src/domain/access";
import { hashPin, verifyPin } from "../../src/lib/pin";
import { createSessionToken, readSessionToken } from "../../src/lib/session";

const activities: Activity[] = [
  { name: "Monitoring ONECLICK (harian)", code: "K01", group: "1. Pengelolaan keluhan & VoC (rutin)", description: "", frequency: "Harian", row: 5 },
];

const valid = {
  date: "2027-01-04", activity: "Monitoring ONECLICK (harian)", description: "Cek laporan",
  start: "08:00", end: "09:30", status: "Selesai", note: "", reason: "lupa menekan Mulai",
};

test("a complete manual entry validates", () => {
  const r = validateEntry(valid, activities, "2027-01-04");
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual([r.value.start, r.value.end], [28_800, 34_200]);
});

test("a correction without a reason is refused", () => {
  const r = validateEntry({ ...valid, reason: " " }, activities, "2027-01-04");
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(r.errors.reason);
});

test("future dates, unknown activities and absurd durations are refused", () => {
  const future = validateEntry({ ...valid, date: "2027-01-05" }, activities, "2027-01-04");
  assert.equal(future.ok === false && !!future.errors.date, true);
  const unknown = validateEntry({ ...valid, activity: "Main game" }, activities, "2027-01-04");
  assert.equal(unknown.ok === false && !!unknown.errors.activity, true);
  const long = validateEntry({ ...valid, start: "06:00", end: "23:00" }, activities, "2027-01-04");
  assert.equal(long.ok === false && !!long.errors.end, true);
});

test("status and end time must agree", () => {
  const a = validateEntry({ ...valid, status: "Proses" }, activities, "2027-01-04");
  assert.equal(a.ok === false && !!a.errors.status, true);
  const b = validateEntry({ ...valid, end: "", status: "Selesai" }, activities, "2027-01-04");
  assert.equal(b.ok === false && !!b.errors.end, true);
  const running = validateEntry({ ...valid, end: "", status: "Proses" }, activities, "2027-01-04");
  assert.equal(running.ok, true);
});

test("finishing as Tertunda needs the obstacle", () => {
  assert.equal(validateFinish({ status: "Tertunda", note: "" }).ok, false);
  assert.equal(validateFinish({ status: "Tertunda", note: "Menunggu data cabang" }).ok, true);
  assert.equal(validateFinish({ status: "Proses", note: "" }).ok, false);
});

test("only Agatha and Melisa can pause without an obstacle note", () => {
  for (const name of ["Agatha Tri Daryanti", "Melisa Zahara"]) {
    assert.equal(canPauseWithoutNote({ name }), true);
    assert.equal(validateFinish({ status: "Tertunda", note: "" }, canPauseWithoutNote({ name })).ok, true);
  }
  for (const user of [{ name: "Safitri" }, { name: "Admin Testing", test: true }, { name: "Melisa Zahara", test: true }]) {
    assert.equal(canPauseWithoutNote(user), false);
    assert.equal(validateFinish({ status: "Tertunda", note: "" }, canPauseWithoutNote(user)).ok, false);
  }
  assert.equal(validateFinish({ status: "Tertunda", note: "x".repeat(501) }, true).ok, false);
});

test("starting needs a listed activity and a description", () => {
  assert.equal(validateStart({ activity: "", description: "x" }, activities).ok, false);
  assert.equal(validateStart({ activity: activities[0]!.name, description: "" }, activities).ok, false);
  assert.equal(validateStart({ activity: activities[0]!.name, description: "Cek" }, activities).ok, true);
});

test("touching intervals do not overlap, crossing ones do", () => {
  assert.equal(intervalsOverlap(0, 10, 10, 20), false);
  assert.equal(intervalsOverlap(0, 11, 10, 20), true);
});

const person = (name: string, role: Person["role"]): Person => ({
  name, jabatan: role === "head" ? "Customer Service Division Head (OCS)" : "Customer Service Analyst",
  hoursPerDay: 6, role, active: true, hasPin: true, mustChangePin: false, row: 5,
});
const team = [person("Agatha", "head"), person("Melisa", "admin"), person("Safitri", "analyst"), person("Budi", "analyst")];
const as = (name: string, role: SessionUser["role"]): SessionUser => ({ name, role, jabatan: "", mustChangePin: false });

test("analysts never see the Division Head; the Admin Analyst sees everyone", () => {
  const safitri = visiblePeople(as("Safitri", "analyst"), team).map((p) => p.name).sort();
  assert.deepEqual(safitri, ["Budi", "Melisa", "Safitri"]);
  const melisa = visiblePeople(as("Melisa", "admin"), team).map((p) => p.name).sort();
  assert.deepEqual(melisa, ["Agatha", "Budi", "Melisa", "Safitri"]);
  assert.equal(isManager("admin"), true);
  assert.equal(isManager("analyst"), false);
});

test("PIN hashing verifies only the right PIN", () => {
  const stored = hashPin("482916");
  assert.equal(verifyPin("482916", stored), true);
  assert.equal(verifyPin("482917", stored), false);
  assert.notEqual(hashPin("482916"), stored); // salted
});

test("session tokens reject tampering and expiry", () => {
  const token = createSessionToken("Melisa Zahara", 1_000_000);
  assert.equal(readSessionToken(token, 1_000_000 + 1000), "Melisa Zahara");
  assert.equal(readSessionToken(token + "x", 1_000_000), null);
  const [body, sig] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ n: "Agatha Tri Daryanti", e: 9_999_999_999 })).toString("base64url");
  assert.equal(readSessionToken(`${forged}.${sig}`, 1_000_000), null);
  assert.ok(body);
  assert.equal(readSessionToken(token, 1_000_000 + 366 * 24 * 3600 * 1000), null);
});

// ── Aturan waktu entri (R14–R16) ─────────────────────────────────────────────

const clock = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number);
  return h! * 3600 + m! * 60;
};
const at = (date: string, hhmm: string) => ({ date, secs: clock(hhmm) });
const slot = (date: string, start: string, end: string | null) => ({
  name: "Melisa", date, start: clock(start), end: end === null ? null : clock(end),
});

test("R15a: a finished entry whose absolute end has not happened is refused, midnight crossing included", () => {
  // 22:00–01:00 filled in at 23:30 today: it ends tomorrow, so it is still in the future.
  const overnight = checkEntryTiming(slot("2027-01-04", "22:00", "01:00"), at("2027-01-04", "23:30"));
  assert.equal(overnight?.field, "end");
  // The audit's repro: 22:00–06:00 "today" at 12:48.
  assert.equal(checkEntryTiming(slot("2027-01-04", "22:00", "06:00"), at("2027-01-04", "12:48"))?.field, "end");
  // Plain same-day cases.
  assert.equal(checkEntryTiming(slot("2027-01-04", "08:00", "13:00"), at("2027-01-04", "12:00"))?.field, "end");
  assert.equal(checkEntryTiming(slot("2027-01-04", "08:00", "12:00"), at("2027-01-04", "12:00")), null);
});

test("R15a: a stale task from yesterday may be corrected once its overnight end has passed", () => {
  const stale = slot("2027-01-03", "16:00", "08:00");
  assert.equal(checkEntryTiming(stale, at("2027-01-04", "09:00")), null);
  assert.equal(checkEntryTiming(stale, at("2027-01-04", "07:00"))?.field, "end");
  // Overnight that finished before this morning is fine at any hour today.
  assert.equal(checkEntryTiming(slot("2027-01-03", "22:00", "01:00"), at("2027-01-04", "01:30")), null);
  assert.equal(checkEntryTiming(slot("2027-01-03", "22:00", "01:00"), at("2027-01-04", "00:30"))?.field, "end");
  assert.equal(checkEntryTiming(slot("2027-01-02", "09:00", "10:00"), at("2027-01-04", "00:01")), null);
});

test("R15b: Proses is only for today, and only once the start time has come", () => {
  assert.equal(checkEntryTiming(slot("2027-01-04", "08:00", null), at("2027-01-04", "09:00")), null);
  assert.equal(checkEntryTiming(slot("2027-01-04", "09:00", null), at("2027-01-04", "09:00")), null);
  assert.equal(checkEntryTiming(slot("2027-01-04", "10:00", null), at("2027-01-04", "09:00"))?.field, "status");
  const yesterday = checkEntryTiming(slot("2027-01-03", "08:00", null), at("2027-01-04", "09:00"));
  assert.equal(yesterday?.field, "status");
  assert.match(yesterday!.message, /hari ini/);
});

test("R16: findRunning sees the owner's open work and can exclude the entry being edited", () => {
  const e = (id: string, name: string, endSecs: number | null, status: "Proses" | "Selesai") => ({
    id, name, date: "2027-01-04", startSecs: clock("08:00"), endSecs, status,
  });
  const list = [e("a", "Melisa", null, "Proses"), e("b", "Budi", null, "Proses"), e("c", "Melisa", clock("09:00"), "Selesai")];
  assert.equal(findRunning(list, "Melisa")?.id, "a");
  assert.equal(findRunning(list, "Melisa", "a"), undefined); // editing the running one itself
  assert.equal(findRunning(list, "Budi", "a")?.id, "b");
  assert.equal(findRunning(list, "Safitri"), undefined);
});

const booked = (id: string, date: string, start: string, end: string | null, name = "Melisa") => ({
  id, name, date, startSecs: clock(start), endSecs: end === null ? null : clock(end),
});

test("R15d: overlap is split at midnight, in both directions", () => {
  const now = at("2027-01-04", "12:00");
  // Candidate crosses midnight into a day that already has an entry.
  const nextMorning = booked("n", "2027-01-05", "00:30", "01:30");
  assert.equal(findClash([nextMorning], slot("2027-01-04", "22:00", "01:00"), now)?.id, "n");
  // An overnight entry from the day before occupies this morning.
  const fromYesterday = booked("y", "2027-01-03", "22:00", "02:00");
  assert.equal(findClash([fromYesterday], slot("2027-01-04", "01:00", "03:00"), now)?.id, "y");
  // …but not once it has ended, and not for another person.
  assert.equal(findClash([fromYesterday], slot("2027-01-04", "02:00", "03:00"), now), undefined);
  assert.equal(findClash([booked("o", "2027-01-05", "00:30", "01:30", "Budi")], slot("2027-01-04", "22:00", "01:00"), now), undefined);
  // Two overnight entries on one night clash; touching ends do not.
  assert.equal(findClash([booked("p", "2027-01-03", "22:00", "02:00")], slot("2027-01-03", "23:00", "01:00"), now)?.id, "p");
  assert.equal(findClash([booked("p", "2027-01-03", "22:00", "02:00")], slot("2027-01-04", "02:00", "03:00"), now), undefined);
});

test("R15d: a running entry reaches 'now' only on today; a past day's running entry stops at midnight", () => {
  const now = at("2027-01-04", "10:00");
  const runningToday = booked("r", "2027-01-04", "08:00", null);
  assert.equal(findClash([runningToday], slot("2027-01-04", "09:00", "09:30"), now)?.id, "r");
  assert.equal(findClash([runningToday], slot("2027-01-04", "10:00", "11:00"), now), undefined);
  const runningStale = booked("s", "2027-01-03", "16:00", null);
  assert.equal(findClash([runningStale], slot("2027-01-04", "09:00", "10:00"), now), undefined);
  assert.equal(findClash([runningStale], slot("2027-01-03", "20:00", "21:00"), now)?.id, "s");
  // Starting the timer (open-ended candidate) right now.
  assert.equal(findClash([booked("c", "2027-01-04", "09:00", "11:00")], slot("2027-01-04", "10:00", null), now)?.id, "c");
});

test("R15d: an entry never clashes with itself", () => {
  const now = at("2027-01-04", "12:00");
  assert.equal(findClash([booked("self", "2027-01-04", "08:00", "09:00")], { ...slot("2027-01-04", "08:00", "10:00"), id: "self" }, now), undefined);
});

test("R14: an end before the start is read as past midnight, and an over-long one says so", () => {
  const long = validateEntry({ ...valid, start: "16:00", end: "08:00" }, activities, "2027-01-04");
  assert.equal(long.ok, false);
  if (!long.ok) {
    assert.match(long.errors.end!, /tengah malam/);
    assert.match(long.errors.end!, /16 j/);
  }
  // Overnight within the limit is still fine.
  assert.equal(validateEntry({ ...valid, start: "22:00", end: "06:00" }, activities, "2027-01-04").ok, true);
  assert.equal(validateEntry({ ...valid, start: "18:00", end: "08:00" }, activities, "2027-01-04").ok, true); // exactly 14 h
  // Same-day over-long keeps the plain message.
  const plain = validateEntry({ ...valid, start: "06:00", end: "23:00" }, activities, "2027-01-04");
  assert.equal(plain.ok === false && /tengah malam/.test(plain.errors.end!), false);
});

test("R38: Tertunda corrections and manual entries allow an empty obstacle note and require a reason", () => {
  const r = validateEntry({ ...valid, status: "Tertunda", note: "" }, activities, "2027-01-04");
  assert.equal(r.ok, true);
  const missingReason = validateEntry({ ...valid, status: "Tertunda", note: "", reason: " " }, activities, "2027-01-04");
  assert.equal(missingReason.ok === false && !!missingReason.errors.reason, true);
  assert.equal(validateEntry({ ...valid, status: "Tertunda", note: "Menunggu data" }, activities, "2027-01-04").ok, true);
  assert.equal(validateEntry({ ...valid, status: "Selesai", note: "" }, activities, "2027-01-04").ok, true);
});

test("R46: entry dates start at 2020-01-01", () => {
  const old = validateEntry({ ...valid, date: "1900-01-01" }, activities, "2027-01-04");
  assert.equal(old.ok === false && !!old.errors.date, true);
  assert.equal(validateEntry({ ...valid, date: "2019-12-31" }, activities, "2027-01-04").ok, false);
  assert.equal(validateEntry({ ...valid, date: "2020-01-01" }, activities, "2027-01-04").ok, true);
});

test("R18: a plan cannot be dated in the past or more than 60 days ahead", () => {
  const plan = { activity: activities[0]!.name, description: "Rapikan laporan" };
  const past = validateTodo({ ...plan, date: "2027-01-03" }, activities, "2027-01-04");
  assert.equal(past.ok, false);
  if (!past.ok) assert.match(past.errors.date!, /muat ulang/i);
  assert.equal(validateTodo({ ...plan, date: "2027-01-04" }, activities, "2027-01-04").ok, true);
  assert.equal(validateTodo(plan, activities, "2027-01-04").ok, true); // defaults to today
  assert.equal(validateTodo({ ...plan, date: "2027-03-05" }, activities, "2027-01-04").ok, true); // +60
  const far = validateTodo({ ...plan, date: "2027-03-06" }, activities, "2027-01-04");
  assert.equal(far.ok === false && !!far.errors.date, true);
});

// ── Aturan Pengaturan (R20, R46, R57): tiap galat membawa kunci kolomnya ───────

test("R20/R46: person fields name the offending column; effective hours are 1–12", () => {
  const ok = { name: "Budi", jabatan: "Customer Service Analyst", hoursPerDay: 6 };
  assert.equal(checkPersonFields(ok), null);
  assert.equal(checkPersonFields({ ...ok, name: "" })?.field, "name");
  assert.equal(checkPersonFields({ ...ok, name: "x".repeat(61) })?.field, "name");
  assert.equal(checkPersonFields({ ...ok, jabatan: "" })?.field, "jabatan");
  assert.equal(checkPersonFields({ ...ok, jabatan: "Staf" })?.field, "jabatan");
  for (const hoursPerDay of [0, 0.5, 12.5, 13, Number.NaN]) {
    assert.equal(checkPersonFields({ ...ok, hoursPerDay })?.field, "hoursPerDay", String(hoursPerDay));
  }
  assert.equal(checkPersonFields({ ...ok, hoursPerDay: 1 }), null);
  assert.equal(checkPersonFields({ ...ok, hoursPerDay: 12 }), null);
});

test("R20: activity fields name the offending column", () => {
  assert.equal(checkActivityFields({ name: "", code: "K01" })?.field, "name");
  assert.equal(checkActivityFields({ name: "Rapat", code: "K1" })?.field, "code");
  assert.equal(checkActivityFields({ name: "Rapat", code: "K01" }), null);
});

test("R20/R46: holiday fields name the offending column; year 2020–2100, label up to 100 characters", () => {
  const ok = { date: "2027-01-01", name: "Tahun Baru", kind: "Libur nasional" };
  assert.equal(checkHolidayFields(ok), null);
  assert.equal(checkHolidayFields({ ...ok, date: "2027-02-30" })?.field, "date");
  assert.equal(checkHolidayFields({ ...ok, date: "1999-12-31" })?.field, "date");
  assert.equal(checkHolidayFields({ ...ok, date: "2101-01-01" })?.field, "date");
  assert.equal(checkHolidayFields({ ...ok, date: "2020-01-01" }), null);
  assert.equal(checkHolidayFields({ ...ok, date: "2100-12-31" }), null);
  assert.equal(checkHolidayFields({ ...ok, name: "  " })?.field, "name");
  assert.equal(checkHolidayFields({ ...ok, name: "x".repeat(101) })?.field, "name");
  assert.equal(checkHolidayFields({ ...ok, name: "x".repeat(100) }), null);
  assert.equal(checkHolidayFields({ ...ok, kind: "Lainnya" })?.field, "kind");
});

test("R17/R57: an activity in use by an entry or an open plan cannot be deleted", () => {
  const entries = [{ activity: "Rapat" }];
  const todos = [
    { activity: "Laporan", status: "Belum" as const },
    { activity: "Audit", status: "Berjalan" as const },
    { activity: "Arsip", status: "Selesai" as const },
    { activity: "Batal", status: "Batal" as const },
  ];
  assert.equal(activityInUse("Rapat", entries, todos), "entries");
  assert.equal(activityInUse("Laporan", entries, todos), "todos");
  assert.equal(activityInUse("Audit", entries, todos), "todos");
  assert.equal(activityInUse("Arsip", entries, todos), null);
  assert.equal(activityInUse("Batal", entries, todos), null);
  assert.equal(activityInUse("Kosong", entries, todos), null);
});

test("alasan boleh kosong hanya untuk akun yang diizinkan (Agatha, Melisa), selainnya tetap wajib", async () => {
  const { canSkipReason } = await import("../../src/domain/access");
  assert.equal(canSkipReason({ name: "Melisa Zahara" }), true);
  assert.equal(canSkipReason({ name: "Agatha Tri Daryanti" }), true);
  assert.equal(canSkipReason({ name: "Safitri" }), false);
  assert.equal(canSkipReason({ name: "Melisa Zahara", test: true }), false);
  const empty = { ...valid, reason: " " };
  const optional = validateEntry(empty, activities, "2027-01-04", true);
  assert.equal(optional.ok, true);
  if (optional.ok) assert.equal(optional.value.reason, "");
  assert.equal(validateEntry(empty, activities, "2027-01-04", false).ok, false);
  assert.equal(validateEntry({ ...valid, reason: "x".repeat(301) }, activities, "2027-01-04", true).ok, false); // yang diisi tetap dibatasi
});
