import assert from "node:assert/strict";
import { test } from "node:test";
import { canUsePiece, defaultLook, earnedPieces, findPiece, pieces, readLook, testReward } from "../src/services/pecas.js";

test("peças: cada código aparece uma vez por tipo", () => {
  assert.equal(new Set(pieces.map((piece) => `${piece.kind}:${piece.id}`)).size, pieces.length);
});

test("peças: escolha antiga ou inválida volta ao padrão", () => {
  assert.deepEqual(readLook(null), defaultLook);
  assert.deepEqual(readLook({ forma: "hexagono", moldura: "nao-existe", outra: 1 }), { ...defaultLook, forma: "hexagono" });
});

test("peças: as ganhas só liberam com as cartas ou o prêmio", () => {
  const lascas = findPiece("estampa", "lascas")!;
  assert.equal(canUsePiece(lascas, { cards: 4, everyRarity: false, rewards: new Set() }), false);
  assert.equal(canUsePiece(lascas, { cards: 5, everyRarity: false, rewards: new Set() }), true);
  const escamas = findPiece("moldura", "escamas")!;
  assert.equal(canUsePiece(escamas, { cards: 99, everyRarity: false, rewards: new Set() }), false);
  assert.equal(canUsePiece(escamas, { cards: 0, everyRarity: false, rewards: new Set(["item:escamas"]) }), true);
  assert.equal(canUsePiece(findPiece("estampa", "garras")!, { cards: 0, everyRarity: false, rewards: new Set() }), true);
});

test("peças: Cinco Cores pede todas as raridades; a do primeiro teste não some ao zerar", () => {
  const colors = findPiece("moldura", "cinco-cores")!;
  assert.equal(canUsePiece(colors, { cards: 99, everyRarity: false, rewards: new Set() }), false);
  assert.equal(canUsePiece(colors, { cards: 5, everyRarity: true, rewards: new Set() }), true);
  const first = findPiece("moldura", "primeiro-teste")!;
  assert.equal(canUsePiece(first, { cards: 99, everyRarity: true, rewards: new Set() }), false);
  assert.equal(canUsePiece(first, { cards: 0, everyRarity: false, rewards: new Set([testReward.id]) }), true);
  assert.deepEqual(earnedPieces.filter((id) => ["cinco-cores", "escamas", "primeiro-teste"].includes(id)).sort(), ["cinco-cores", "escamas"]);
});
