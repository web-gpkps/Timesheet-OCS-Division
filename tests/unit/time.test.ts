import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dateToSerial,
  durationHours,
  formatClock,
  fractionToSecs,
  isIsoDate,
  jakartaNow,
  parseClock,
  secsToFraction,
  serialToDate,
  weekdayOf,
} from "../../src/lib/time";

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
