import assert from "node:assert/strict";
import { test } from "node:test";
import { findOpenDuplicate } from "../../src/domain/todo-dup";
import type { Todo } from "../../src/domain/types";

const todo = (over: Partial<Todo>): Todo => ({
  id: "t1", date: "2026-12-16", name: "Melisa Zahara", activity: "Rapat", description: "Reff request  Bu Agatha",
  status: "Belum", entryId: "", createdAt: "", ...over,
});
const input = { date: "2026-12-16", activity: "Rapat", description: "reff request bu agatha" };

test("rencana terbuka yang sama (abaikan huruf dan spasi) dianggap kembar", () => {
  assert.equal(findOpenDuplicate([todo({})], "Melisa Zahara", input)?.id, "t1");
  assert.equal(findOpenDuplicate([todo({ status: "Berjalan" })], "Melisa Zahara", input)?.id, "t1");
});

test("tidak kembar bila selesai, batal, milik orang lain, uraian beda, atau tanggalnya di depan", () => {
  assert.equal(findOpenDuplicate([todo({ status: "Selesai" }), todo({ status: "Batal" })], "Melisa Zahara", input), undefined);
  assert.equal(findOpenDuplicate([todo({})], "Safitri", input), undefined);
  assert.equal(findOpenDuplicate([todo({ description: "lain" })], "Melisa Zahara", input), undefined);
  assert.equal(findOpenDuplicate([todo({ date: "2026-12-20" })], "Melisa Zahara", input), undefined);
});

test("rencana terbuka dari hari sebelumnya juga dianggap kembar", () => {
  assert.equal(findOpenDuplicate([todo({ date: "2026-12-10" })], "Melisa Zahara", input)?.id, "t1");
});
