import assert from "node:assert/strict";
import { test } from "node:test";
import { orderTodos } from "../../src/domain/todo-order";

type S = "Belum" | "Berjalan" | "Selesai" | "Batal";
const t = (id: string, status: S, tertunda = false) => ({ id, status, tertunda });

test("berjalan paling atas, lalu tertunda, lalu rencana baru (terbaru di atas), selesai paling bawah", () => {
  const list = [t("a", "Selesai"), t("b", "Belum"), t("c", "Belum", true), t("d", "Berjalan"), t("e", "Belum"), t("f", "Belum", true), t("g", "Berjalan")];
  assert.deepEqual(orderTodos(list).map((x) => x.id), ["d", "g", "f", "c", "e", "b", "a"]);
});

test("daftar kosong dan tanpa tertunda tetap aman", () => {
  assert.deepEqual(orderTodos([]), []);
  assert.deepEqual(orderTodos([t("1", "Belum"), t("2", "Belum")]).map((x) => x.id), ["2", "1"]);
});
