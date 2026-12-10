import assert from "node:assert/strict";
import test from "node:test";
import { canEditEntryOf, canSeeTestData, isAdmin, isManagerUser, visiblePeople } from "../../src/domain/access";
import { isTestName, TEST_ACCOUNT_NAME } from "../../src/domain/test-account";
import type { Person, SessionUser } from "../../src/domain/types";

const person = (name: string, role: Person["role"]): Person => ({
  name, jabatan: role === "head" ? "Division Head" : "Analyst", hoursPerDay: 6, role, active: true, hasPin: true, mustChangePin: false, row: 5,
});
const people = [person("Agatha", "head"), person("Melisa Zahara", "admin"), person("Safitri", "analyst")];
const user = (name: string, role: SessionUser["role"], test?: boolean): SessionUser => ({ name, role, jabatan: "", mustChangePin: false, ...(test && { test }) });

const tester = user(TEST_ACCOUNT_NAME, "analyst", true);
const melisa = user("Melisa Zahara", "admin");
const safitri = user("Safitri", "analyst");
const agatha = user("Agatha", "head");

test("akun uji: nama dikenali tanpa peduli huruf besar/kecil dan spasi di tepi", () => {
  assert.equal(isTestName("Admin Testing"), true);
  assert.equal(isTestName("  admin testing "), true);
  assert.equal(isTestName("Admin Testing 2"), false);
  assert.equal(isTestName("Melisa Zahara"), false);
});

test("akun uji: hak lihat seperti manajer, hak ubah seperti Analyst", () => {
  assert.equal(isManagerUser(tester), true);
  assert.equal(isAdmin(tester.role), false);
  assert.equal(visiblePeople(tester, people).length, 3);
  // Hanya data sendiri yang boleh diubah; milik pegawai asli tidak.
  assert.equal(canEditEntryOf(tester, TEST_ACCOUNT_NAME), true);
  assert.equal(canEditEntryOf(tester, "Safitri"), false);
  assert.equal(canEditEntryOf(tester, "Melisa Zahara"), false);
});

test("akun uji: pengguna biasa tidak mendapat hak lihat tambahan", () => {
  assert.equal(isManagerUser(safitri), false);
  assert.equal(isManagerUser(agatha), true);
  assert.equal(isManagerUser(melisa), true);
});

test("data uji hanya terlihat oleh akun uji dan Admin Analyst", () => {
  assert.equal(canSeeTestData(tester), true);
  assert.equal(canSeeTestData(melisa), true);
  assert.equal(canSeeTestData(agatha), false);
  assert.equal(canSeeTestData(safitri), false);
});
