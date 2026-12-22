import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseCatalog } from "../src/services/catalog-schema.js";
import { drawPack, rarityChances } from "../src/services/sorteio.js";

/** Sorteio com semente fixa: o teste dá sempre o mesmo resultado. */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const { rarities } = parseCatalog(JSON.parse(readFileSync("catalog/cards.json", "utf-8")), { includeTest: true });
const cardsOf = (counts: Record<string, number>) =>
  Object.entries(counts).flatMap(([rarity, count]) => Array.from({ length: count }, (_, index) => ({ id: `${rarity}-${index}`, rarity })));
const none = new Set<string>();

test("as proporções seguem a chance de cada raridade", () => {
  const cards = cardsOf({ comum: 10, incomum: 10, rara: 10, epica: 10, lendaria: 10 });
  const expected = rarityChances(rarities, cards);
  const random = seeded(1);
  const draws = 200_000;
  const seen = new Map<string, number>();
  for (let index = 0; index < draws; index++) {
    const [card] = drawPack({ cards, rarities, owned: none, count: 1, random });
    seen.set(card!.rarity, (seen.get(card!.rarity) ?? 0) + 1);
  }
  for (const [rarity, chance] of expected) {
    const real = (seen.get(rarity)! / draws) * 100;
    assert.ok(Math.abs(real - chance) < 0.5, `${rarity}: esperado ${chance}%, saiu ${real}%`);
  }
});

test("raridade sem carta reparte a chance entre as outras", () => {
  const chances = rarityChances(
    [{ id: "a", chance: 50 }, { id: "b", chance: 25 }, { id: "c", chance: 25 }],
    cardsOf({ a: 1, b: 1 }),
  );
  assert.deepEqual([...chances.keys()], ["a", "b"]);
  assert.ok(Math.abs(chances.get("a")! - 66.667) < 0.01);
  assert.ok(Math.abs([...chances.values()].reduce((sum, value) => sum + value, 0) - 100) < 1e-9);
});

test("nunca repete carta no mesmo pacote, nem com poucas cartas", () => {
  const random = seeded(2);
  for (const counts of [{ epica: 3 }, { epica: 3, lendaria: 1, rara: 1 }, { comum: 1, lendaria: 2 }]) {
    for (let index = 0; index < 5_000; index++) {
      const pack = drawPack({ cards: cardsOf(counts), rarities, owned: none, count: 3, random });
      assert.equal(new Set(pack.map((card) => card.id)).size, 3);
    }
  }
});

test("menos cartas do que o pacote pede: devolve só as que existem", () => {
  assert.equal(drawPack({ cards: cardsOf({ comum: 2 }), rarities, owned: none, count: 3 }).length, 2);
  assert.equal(drawPack({ cards: [], rarities, owned: none, count: 3 }).length, 0);
});

test("raridades com chance 0 só saem quando não há outra opção", () => {
  const zero = [{ id: "a", chance: 0 }, { id: "b", chance: 10 }];
  for (let index = 0; index < 500; index++) {
    assert.equal(drawPack({ cards: cardsOf({ a: 5, b: 5 }), rarities: zero, owned: none, count: 1 })[0]!.rarity, "b");
  }
  assert.equal(drawPack({ cards: cardsOf({ a: 3 }), rarities: zero, owned: none, count: 3 }).length, 3);
});

test("na mesma raridade, a carta que falta sai 3 vezes mais", () => {
  const cards = cardsOf({ comum: 2 });
  const random = seeded(3);
  let fresh = 0;
  for (let index = 0; index < 40_000; index++) {
    if (drawPack({ cards, rarities, owned: new Set(["comum-0"]), count: 1, random })[0]!.id === "comum-1") fresh++;
  }
  assert.ok(Math.abs(fresh / 40_000 - 0.75) < 0.01);
});
