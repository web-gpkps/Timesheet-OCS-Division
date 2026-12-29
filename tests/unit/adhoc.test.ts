import assert from "node:assert/strict";
import { test } from "node:test";
import { adhocHolder } from "../../src/domain/adhoc";

const a = (name: string, code: string, group: string) => ({ name, code, group });
const g9 = "9. Di luar rencana kerja";

test("judul yang diketik masuk ke kegiatan Agenda Lainnya, bukan Rapat / koordinasi lain", () => {
  const list = [a("Monitoring", "K01", "1. Pengelolaan"), a("Rapat / koordinasi lain", "X04", g9), a("Agenda Lainnya", "X14", g9)];
  assert.equal(adhocHolder(list), "Agenda Lainnya");
});

test("bila Agenda Lainnya belum ada: Rapat / koordinasi lain (X04), lalu kegiatan pertama kelompok 9", () => {
  assert.equal(adhocHolder([a("Penugasan", "X01", g9), a("Rapat / koordinasi lain", "X04", g9)]), "Rapat / koordinasi lain");
  assert.equal(adhocHolder([a("Penugasan", "X01", g9), a("Lain", "X09", g9)]), "Penugasan");
  assert.equal(adhocHolder([a("Monitoring", "K01", "1. Pengelolaan")]), "");
});
