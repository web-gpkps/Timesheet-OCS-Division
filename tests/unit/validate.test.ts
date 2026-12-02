import assert from "node:assert/strict";
import { test } from "node:test";
import { isManager, visiblePeople } from "../../src/domain/access";
import type { Activity, Person, SessionUser } from "../../src/domain/types";
import { intervalsOverlap, validateEntry, validateFinish, validateStart } from "../../src/domain/validate";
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
const team = [person("Agatha", "head"), person("Meliza", "admin"), person("Safitri", "analyst"), person("Budi", "analyst")];
const as = (name: string, role: SessionUser["role"]): SessionUser => ({ name, role, jabatan: "", mustChangePin: false });

test("analysts never see the Division Head; the Admin Analyst sees everyone", () => {
  const safitri = visiblePeople(as("Safitri", "analyst"), team).map((p) => p.name).sort();
  assert.deepEqual(safitri, ["Budi", "Meliza", "Safitri"]);
  const meliza = visiblePeople(as("Meliza", "admin"), team).map((p) => p.name).sort();
  assert.deepEqual(meliza, ["Agatha", "Budi", "Meliza", "Safitri"]);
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
  const token = createSessionToken("Meliza Zahara", 1_000_000);
  assert.equal(readSessionToken(token, 1_000_000 + 1000), "Meliza Zahara");
  assert.equal(readSessionToken(token + "x", 1_000_000), null);
  const [body, sig] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ n: "Agatha Tri Daryanti", e: 9_999_999_999 })).toString("base64url");
  assert.equal(readSessionToken(`${forged}.${sig}`, 1_000_000), null);
  assert.ok(body);
  assert.equal(readSessionToken(token, 1_000_000 + 366 * 24 * 3600 * 1000), null);
});
