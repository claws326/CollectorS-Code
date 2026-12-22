import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCatalog } from "../src/services/catalog-schema.js";
import { isReleased, nextRelease } from "../src/services/estreia.js";
import { localDate } from "../src/services/time.js";

test("estreia: véspera, virada e dia seguinte, no fuso do jogo", () => {
  const card = { release: "2027-02-08" };
  const on = (instant: string) => isReleased(card, localDate("America/Sao_Paulo", new Date(instant)));
  assert.equal(on("2027-02-07T15:00:00-03:00"), false);
  assert.equal(on("2027-02-07T23:59:59-03:00"), false);
  assert.equal(on("2027-02-08T00:00:00-03:00"), true);
  assert.equal(on("2027-02-09T12:00:00-03:00"), true);
  assert.equal(isReleased({}, "2020-01-01"), true);
});

test("estreia: o aviso mostra só a próxima data", () => {
  const cards = [{}, { release: "2027-03-01" }, { release: "2027-02-08" }, { release: "2026-01-01" }];
  assert.equal(nextRelease(cards, "2027-02-07"), "2027-02-08");
  assert.equal(nextRelease(cards, "2027-02-08"), "2027-03-01");
  assert.equal(nextRelease(cards, "2027-03-01"), null);
});

test("estreia: data errada não passa, e o erro diz o nome da carta", () => {
  const catalog = (release: string) => ({
    rarities: [{ id: "comum", name: "Comum", symbol: "◆", color: "#999999" }],
    cards: [{ id: "a", name: "Carta A", rarity: "comum", image: "a.png", artist: "X", release }],
  });
  for (const wrong of ["2027-02-30", "08/02/2027", "2027-2-8", "amanhã"]) {
    assert.throws(() => parseCatalog(catalog(wrong), { includeTest: true }), /Carta A.*AAAA-MM-DD/s);
  }
  assert.equal(parseCatalog(catalog("2027-02-08"), { includeTest: true }).cards[0]!.release, "2027-02-08");
});
