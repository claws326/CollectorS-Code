import assert from "node:assert/strict";
import { test } from "node:test";
import { accentColor, canUsePiece, defaultLook, earnedPieces, findPiece, pieces, readLook, storeLook, testReward } from "../src/services/pecas.js";

test("peças: cada código aparece uma vez por tipo", () => {
  assert.equal(new Set(pieces.map((piece) => `${piece.kind}:${piece.id}`)).size, pieces.length);
});

test("peças: escolha antiga ou inválida volta ao padrão", () => {
  assert.deepEqual(readLook(null), defaultLook);
  assert.deepEqual(readLook({ forma: "hexagono", moldura: "nao-existe", outra: 1 }), { ...defaultLook, forma: "hexagono" });
});

test("peças: Escamas, Cinco Cores e Constelação saíram, e quem usava volta ao padrão", () => {
  assert.equal(findPiece("moldura", "escamas"), undefined);
  assert.equal(findPiece("moldura", "cinco-cores"), undefined);
  assert.equal(findPiece("estampa", "constelacao"), undefined);
  assert.deepEqual(readLook({ moldura: "escamas", estampa: "constelacao" }), defaultLook);
});

test("peças: as ganhas só liberam com as cartas ou o prêmio", () => {
  const lascas = findPiece("estampa", "lascas")!;
  assert.equal(canUsePiece(lascas, { cards: 4, rewards: new Set() }), false);
  assert.equal(canUsePiece(lascas, { cards: 5, rewards: new Set() }), true);
  assert.equal(canUsePiece(findPiece("estampa", "garras")!, { cards: 0, rewards: new Set() }), true);
  const first = findPiece("moldura", "primeiro-teste")!;
  assert.equal(canUsePiece(first, { cards: 99, rewards: new Set() }), false);
  assert.equal(canUsePiece(first, { cards: 0, rewards: new Set([testReward.id]) }), true);
  assert.deepEqual(earnedPieces, ["lascas"]);
});

test("peças: cor de destaque livre (#rrggbb) vale, e texto qualquer não", () => {
  assert.equal(readLook({ destaque: "#FF8800" }).destaque, "#ff8800");
  assert.equal(accentColor({ destaque: "#ff8800" }), "#ff8800");
  assert.equal(accentColor({ destaque: "rosa" }), "#ec4899");
  assert.equal(readLook({ destaque: "red" }).destaque, null);
  assert.equal(readLook({ destaque: "#ff88" }).destaque, null);
});

test("peças: estampa do banner e do Display separadas; perfis antigos ficam iguais", () => {
  // Antes da mudança só havia uma estampa: o Display continua com ela.
  assert.equal(readLook({ estampa: "ondas" })["estampa-display"], "ondas");
  assert.equal(readLook({ estampa: "ondas", "estampa-display": "garras" })["estampa-display"], "garras");
  // "Display sem estampa" é guardado de um jeito que não volta a copiar a do banner.
  const stored = storeLook({ ...defaultLook, estampa: "ondas", "estampa-display": null });
  assert.equal(readLook(stored)["estampa-display"], null);
  assert.equal(readLook(stored).estampa, "ondas");
});
