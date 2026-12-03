import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dateToSerial,
  durationHours,
  formatClock,
  formatHours,
  fractionToSecs,
  isIsoDate,
  jakartaNow,
  parseClock,
  secsToFraction,
  serialToDate,
  weekdayOf,
} from "../../src/lib/time";
import { safeFileName, shortNames } from "../../src/lib/names";

test("dates round-trip through Sheets serial numbers", () => {
  // 2027-01-04 is serial 46391 in Google Sheets / Excel (1900 date system).
  assert.equal(dateToSerial("2027-01-04"), 46391);
  assert.equal(serialToDate(46391), "2027-01-04");
  assert.equal(serialToDate(dateToSerial("2028-02-29")), "2028-02-29");
});

test("times round-trip through day fractions to the second", () => {
  for (const secs of [0, 1, 59, 3600, 8 * 3600 + 30 * 60, 17 * 3600 + 18 * 60 + 6, 86_399]) {
    assert.equal(fractionToSecs(secsToFraction(secs)), secs, `secs=${secs}`);
  }
});

test("Jakarta time is UTC+7 regardless of host zone", () => {
  // 2026-12-01T10:19:28Z is 17:19:28 in Jakarta.
  const now = jakartaNow(Date.UTC(2026, 11, 1, 10, 19, 28));
  assert.equal(now.date, "2026-12-01");
  assert.equal(formatClock(now.secs, true), "17:19:28");
  // 20:00 UTC is already the next day in Jakarta.
  assert.equal(jakartaNow(Date.UTC(2026, 11, 1, 20, 0, 0)).date, "2026-12-02");
});

test("duration matches the sheet formula ROUND(MOD(F-E,1)*24,2)", () => {
  assert.equal(durationHours(8 * 3600, 9 * 3600 + 30 * 60), 1.5);
  assert.equal(durationHours(22 * 3600, 2 * 3600), 4); // crosses midnight
  assert.equal(durationHours(8 * 3600, 8 * 3600 + 100), 0.03);
});

test("clock parsing", () => {
  assert.equal(parseClock("08:30"), 30_600);
  assert.equal(parseClock("8:05:09"), 8 * 3600 + 5 * 60 + 9);
  assert.equal(parseClock("24:00"), null);
  assert.equal(parseClock("12:60"), null);
  assert.equal(parseClock("abc"), null);
});

test("ISO date validation rejects impossible dates", () => {
  assert.equal(isIsoDate("2027-02-29"), false);
  assert.equal(isIsoDate("2027-13-01"), false);
  assert.equal(isIsoDate("2027-01-04"), true);
  assert.equal(weekdayOf("2027-01-04"), 1); // Monday
});

test("R34: one duration format — '1 j 30 mnt', '30 mnt', '< 1 mnt', '0 mnt'", () => {
  assert.equal(formatHours(1.5), "1 j 30 mnt");
  assert.equal(formatHours(2.75), "2 j 45 mnt");
  assert.equal(formatHours(2), "2 j");
  assert.equal(formatHours(0.5), "30 mnt");
  assert.equal(formatHours(0.03), "2 mnt");
  assert.equal(formatHours(0.01), "< 1 mnt");
  assert.equal(formatHours(30 / 3600), "< 1 mnt"); // 30 seconds, as the Ribbon computes it
  assert.equal(formatHours(1 / 60), "1 mnt");
  assert.equal(formatHours(0), "0 mnt");
  assert.equal(formatHours(16), "16 j");
});

test("R25: short names are unique and as short as possible", () => {
  const labels = shortNames(["Dev Division Head", "Dev Admin Analyst", "Dev Analyst Satu", "Dev Analyst Dua"]);
  assert.equal(labels.get("Dev Division Head"), "Dev Division");
  assert.equal(labels.get("Dev Admin Analyst"), "Dev Admin");
  assert.equal(labels.get("Dev Analyst Satu"), "Dev Analyst Satu");
  assert.equal(labels.get("Dev Analyst Dua"), "Dev Analyst Dua");
  assert.equal(new Set(labels.values()).size, 4);
});

test("R25: a unique first name stays a first name; extra spaces and case do not cause collisions", () => {
  const labels = shortNames(["Agatha Tri Daryanti", "Meliza  Zahara", "Safitri Dewi"]);
  assert.deepEqual([...labels.values()], ["Agatha", "Meliza", "Safitri"]);
  const same = shortNames(["Budi Santoso", "budi Hartono"]);
  assert.deepEqual([...same.values()], ["Budi Santoso", "budi Hartono"]);
});

test("R25: a name that is a prefix of another keeps a distinct label; identical names fall back to the full name", () => {
  const labels = shortNames(["Dev Analyst", "Dev Analyst Satu"]);
  assert.equal(labels.get("Dev Analyst"), "Dev Analyst");
  assert.equal(labels.get("Dev Analyst Satu"), "Dev Analyst Satu");
  assert.equal(new Set(labels.values()).size, 2);
  assert.equal(shortNames(["Solo"]).get("Solo"), "Solo");
  assert.equal(shortNames([]).size, 0);
});

test("R25: safeFileName keeps CSV names portable", () => {
  assert.equal(safeFileName("Dev Analyst Satu"), "Dev-Analyst-Satu");
  assert.equal(safeFileName("Ayu / Siti: <Tim>?"), "Ayu-Siti-Tim");
  assert.equal(safeFileName("Zoë Müller"), "Zoe-Muller");
  assert.equal(safeFileName("..\\..//"), "data");
  assert.equal(safeFileName("   "), "data");
  assert.ok(safeFileName("x".repeat(200)).length <= 60);
});
