import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { renderFramedCard } from "../src/services/frame.js";

// Usa só uma imagem neutra (cinza liso) criada aqui: nenhuma arte do projeto é aberta.

test("holo: brilha só na arte, nunca na borda nem na faixa do nome", async () => {
  const art = await sharp({ create: { width: 500, height: 700, channels: 3, background: "#808080" } }).png().toBuffer();
  const rarity = { id: "r", name: "Rara", symbol: "★", color: "#a28dff" };
  for (const frame of ["borda", "classica", "arte-inteira"]) {
    for (const description of ["", "EXEMPLO"]) {
      const card = { id: "x", name: "EXEMPLO", description, number: 1, rarityInfo: rarity, frame, focus: "centro" };
      const { mask } = await renderFramedCard(card as never, art, null);
      const { data, info } = await sharp(mask).greyscale().raw().toBuffer({ resolveWithObject: true });
      const at = (x: number, y: number) => data[(y * info.width + x) * info.channels];
      const where = `${frame} ${description ? "com" : "sem"} descrição`;
      for (const [x, y] of [[5, 5], [10, 400], [620, 870], [315, 875]]) assert.equal(at(x, y), 0, `${where}: borda em ${x},${y}`);
      assert.equal(at(110, 110), 0, `${where}: faixa do nome`);
      assert.equal(at(315, 340), 255, `${where}: meio da arte`);
    }
  }
});
