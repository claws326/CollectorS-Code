import assert from "node:assert/strict";
import { test } from "node:test";
import { canUsePiece, defaultLook, findPiece, pieces, readLook } from "../src/services/pecas.js";

test("peças: cada código aparece uma vez por tipo", () => {
  assert.equal(new Set(pieces.map((piece) => `${piece.kind}:${piece.id}`)).size, pieces.length);
});

test("peças: escolha antiga ou inválida volta ao padrão", () => {
  assert.deepEqual(readLook(null), defaultLook);
  assert.deepEqual(readLook({ forma: "hexagono", moldura: "nao-existe", outra: 1 }), { ...defaultLook, forma: "hexagono" });
});

test("peças: as ganhas só liberam com as cartas ou o prêmio", () => {
  const lascas = findPiece("estampa", "lascas")!;
  assert.equal(canUsePiece(lascas, { cards: 4, rewards: new Set() }), false);
  assert.equal(canUsePiece(lascas, { cards: 5, rewards: new Set() }), true);
  const escamas = findPiece("moldura", "escamas")!;
  assert.equal(canUsePiece(escamas, { cards: 99, rewards: new Set() }), false);
  assert.equal(canUsePiece(escamas, { cards: 0, rewards: new Set(["item:escamas"]) }), true);
  assert.equal(canUsePiece(findPiece("estampa", "garras")!, { cards: 0, rewards: new Set() }), true);
});
