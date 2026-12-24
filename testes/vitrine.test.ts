import assert from "node:assert/strict";
import { test } from "node:test";
import { backgroundPresets } from "../src/services/backgrounds.js";
import { pieces } from "../src/services/pecas.js";
import { backgroundSvg, displaySlots, drawingOf, mix } from "../src/services/vitrine-desenho.js";

test("imagens do Discord: todo fundo pronto e toda estampa têm desenho", () => {
  const fallback = drawingOf(null);
  for (const preset of backgroundPresets) assert.notDeepEqual(drawingOf(`preset:${preset.id}`), fallback, preset.id);
  for (const piece of pieces.filter((entry) => entry.kind === "estampa")) {
    assert.match(backgroundSvg(100, 50, null, piece.id).toString(), /url\(#estampa\)/, piece.id);
  }
});

test("imagens do Discord: valor estranho vira o fundo padrão, sem entrar no desenho", () => {
  const svg = backgroundSvg(100, 50, '"><script>', '"><x').toString();
  assert.ok(!svg.includes("script") && !svg.includes("<x"));
  assert.equal(mix("#000000", "#ffffff", 0.5), "#808080");
});

test("imagens do Discord: as cartas do Display cabem na imagem, em toda disposição", () => {
  for (const layout of [null, "podio", "lado", "uma"]) {
    for (const place of Object.values(displaySlots(layout, 720, 420))) {
      assert.ok(place.x >= 0 && place.y >= 0 && place.x + place.w <= 720 && place.y + place.h <= 420, String(layout));
    }
  }
});
