import assert from "node:assert/strict";
import { test } from "node:test";
import { packsReady, withReadyPacks } from "../src/services/pacotes.js";

/** Simula alguém que entra só nos dias dados e abre tudo o que tem. */
function opened(days: number[]) {
  const date = (day: number) => new Date(Date.UTC(2026, 0, 1 + day)).toISOString().slice(0, 10);
  let row: Parameters<typeof packsReady>[0] = null;
  let total = 0;
  for (const day of days) {
    for (let ready = packsReady(row, date(day)); ready > 0; ready = packsReady(row, date(day))) {
      total++;
      row = { last_pack_day: date(day), pack_stock: ready - 1, stock_day: date(day) };
    }
  }
  return total;
}

test("conta nova começa com 1 pacote", () => assert.equal(opened([0]), 1));

test("quem entra uma vez por semana recebe o mesmo que quem entra todo dia", () => {
  const daily = opened(Array.from({ length: 29 }, (_, day) => day));
  assert.equal(daily, 29);
  assert.equal(opened([0, 7, 14, 21, 28]), daily);
});

test("guarda no máximo 7", () => assert.equal(opened([0, 40]), 8));

test("na virada do dia aparece só mais 1", () => {
  const row = { last_pack_day: "2026-01-31", pack_stock: 0, stock_day: "2026-01-31" };
  assert.equal(packsReady(row, "2026-01-31"), 0);
  assert.equal(packsReady(row, "2026-02-01"), 1);
  assert.equal(packsReady({ ...row, pack_stock: 3 }, "2026-02-01"), 4);
});

test("quem jogava antes da mudança não perde nem ganha pacote a mais", () => {
  assert.equal(packsReady({ last_pack_day: "2026-01-10" }, "2026-01-10"), 0);
  assert.equal(packsReady({ last_pack_day: "2026-01-10" }, "2026-01-11"), 1);
  assert.equal(packsReady({ last_pack_day: null }, "2026-01-11"), 1);
});

test("relógio atrasado não tira pacote", () => {
  assert.equal(packsReady({ last_pack_day: "2026-01-10", pack_stock: 2, stock_day: "2026-01-10" }, "2026-01-09"), 2);
});

test("pacotes: a cópia de segurança leva os pacotes juntados até o dia dela", () => {
  const rows = withReadyPacks(
    [
      { user_id: "1", pack_stock: 2, stock_day: "2027-01-05", last_pack_day: "2027-01-05" },
      { user_id: "2", pack_stock: 0, stock_day: "2027-01-10", last_pack_day: "2027-01-10" },
      { user_id: "3", pack_stock: 0, stock_day: null, last_pack_day: "2027-01-07" },
    ],
    "2027-01-10",
  );
  assert.deepEqual(rows.map((row) => row.pack_stock), [7, 0, 3]);
  assert.equal((rows[0] as Record<string, unknown>).user_id, "1");
});
