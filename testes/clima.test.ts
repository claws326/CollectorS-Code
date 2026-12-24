import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCatalog } from "../src/services/catalog-schema.js";

const catalog = (album: Record<string, unknown>) => ({
  rarities: [{ id: "comum", name: "Comum", symbol: "◆", color: "#999999" }],
  cards: [{ id: "a", name: "Carta A", rarity: "comum", image: "a.png", artist: "X", collection: "Doces" }],
  albums: [{ id: "doces", title: "Doces", collection: "Doces", size: 1, ...album }],
});
const parse = (album: Record<string, unknown>) => parseCatalog(catalog(album), { includeTest: true });

test("clima: aceita imagens escolhidas, e sem elas continua valendo", () => {
  assert.deepEqual(parse({ weather: "doces", "weather-pieces": ["bala.png", "pirulito-2.webp", "Donut_3.svg"] }).albums[0]!["weather-pieces"], ["bala.png", "pirulito-2.webp", "Donut_3.svg"]);
  assert.equal(parse({ weather: "doces" }).albums[0]!["weather-pieces"], undefined);
});

test("clima: só nome de arquivo de imagem, sem pastas nem endereços", () => {
  for (const wrong of ["../segredo.png", "pasta/bala.png", "https://x.com/a.png", "bala.gif", "bala", "bala png.png", 'a".png']) {
    assert.throws(() => parse({ weather: "doces", "weather-pieces": [wrong] }), /nome do arquivo/, wrong);
  }
});

test("clima: imagens sem clima, repetidas ou demais são recusadas", () => {
  assert.throws(() => parse({ "weather-pieces": ["bala.png"] }), /não tem "weather"/);
  assert.throws(() => parse({ weather: "doces", "weather-pieces": ["bala.png", "BALA.png"] }), /repetida/);
  assert.throws(() => parse({ weather: "doces", "weather-pieces": Array.from({ length: 9 }, (_, i) => `b${i}.png`) }), /No máximo 8/);
});
