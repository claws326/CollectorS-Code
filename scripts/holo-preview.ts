// Pré-visualiza os efeitos holográficos do GIF (Discord) sem abrir o bot.
//
//   npm run holo:preview                      → todos os efeitos na primeira carta com máscara
//   npm run holo:preview -- exemplo-brasa     → numa carta específica (pelo id)
//   npm run holo:preview -- ouro galaxia      → só esses efeitos
//
// Resultado em catalog/previews/holo/: um GIF por efeito e uma folha com todos lado a lado.

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { holoEffects, holoKeywords, isHoloKeyword, normalizeHoloWord, type HoloKeyword } from "../src/holo/efeitos.js";
import { encodeHoloGif, holoHeight, holoWidth, renderHoloFrames } from "../src/holo/render.js";
import { parseCatalog } from "../src/services/catalog-schema.js";

const root = process.cwd();
const outDir = join(root, "catalog", "previews", "holo");

const { cards } = parseCatalog(JSON.parse(await readFile(join(root, "catalog", "cards.json"), "utf-8")), { includeTest: true });
const args = process.argv.slice(2).map(normalizeHoloWord);

const requested = args.filter(isHoloKeyword);
const effects: HoloKeyword[] = requested.length
  ? requested
  : holoKeywords.filter((word) => holoEffects[word].tipo !== "modificador");

/** A carta montada (catalog/previews, gerada pelo upload) ou a arte original. */
function filesOf(card: (typeof cards)[number]) {
  const preview = join(root, "catalog", "previews", `${card.id}.png`);
  if (card.frame !== "nenhuma" && existsSync(preview)) {
    return { art: preview, mask: join(root, "catalog", "previews", `${card.id}.mask.png`) };
  }
  return {
    art: join(root, "catalog", "images", card.image),
    mask: card.mask ? join(root, "catalog", "images", card.mask) : null,
  };
}

const card =
  cards.find((entry) => args.includes(entry.id)) ??
  cards.find((entry) => existsSync(filesOf(entry).art) && filesOf(entry).mask) ??
  cards[0];
if (!card) throw new Error("O catálogo não tem cartas.");

const files = filesOf(card);
const art = await readFile(files.art);
const mask = files.mask && existsSync(files.mask) ? await readFile(files.mask) : null;
await mkdir(outDir, { recursive: true });

console.log(`Carta: ${card.name} (${card.id})${mask ? "" : " · sem máscara"}`);

const tiles: sharp.OverlayOptions[] = [];
const columns = Math.min(5, effects.length);
const labelHeight = 34;

for (const [index, effect] of effects.entries()) {
  const started = Date.now();
  const input = { id: card.id, art, mask, holoType: [effect], rarityColor: card.rarityInfo.color };
  const { base, frames } = await renderHoloFrames(input);
  const still = await sharp(Buffer.from(frames[5]!), { raw: { width: holoWidth, height: holoHeight, channels: 4 } })
    .png()
    .toBuffer();
  const gif = encodeHoloGif(base, frames);
  await writeFile(join(outDir, `${card.id}-${effect}.gif`), gif);
  const label = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${holoWidth}" height="${labelHeight}"><text x="8" y="24" font-family="Segoe UI, sans-serif" font-size="20" fill="#eeeaff">${effect}</text></svg>`,
  );
  const left = (index % columns) * holoWidth;
  const top = Math.floor(index / columns) * (holoHeight + labelHeight);
  tiles.push({ input: label, left, top }, { input: still, left, top: top + labelHeight });

  console.log(`  ${effect.padEnd(10)} ${(gif.length / 1024).toFixed(0).padStart(5)} KB  ${Date.now() - started} ms`);
}

const rows = Math.ceil(effects.length / columns);
const sheet = join(outDir, `${card.id}-todos.png`);
await sharp({
  create: {
    width: columns * holoWidth,
    height: rows * (holoHeight + labelHeight),
    channels: 4,
    background: "#0b0a17",
  },
})
  .composite(tiles)
  .png()
  .toFile(sheet);

console.log(`\nGIFs e folha de comparação em ${outDir}`);
