import { createHash } from "node:crypto";
import sharp, { type OverlayOptions } from "sharp";
import type { Focus, FrameStyle, ParsedCard } from "./catalog-schema.js";

// Monta a carta final (arte + moldura + textos) e a máscara holográfica correspondente.
// Usado pelo `npm run catalog:upload`; o bot só lê as imagens prontas do bucket.

export const cardWidth = 630;
export const cardHeight = 882;
/** Mude ao alterar o desenho da moldura: força todas as cartas a serem montadas de novo. */
const frameVersion = 12;

const font = "Segoe UI, DejaVu Sans, Arial, sans-serif";

type Box = { x: number; y: number; w: number; h: number; r: number };

const layouts: Record<Exclude<FrameStyle, "nenhuma" | "borda">, { art: Box }> = {
  classica: { art: { x: 50, y: 116, w: 530, h: 460, r: 14 } },
  "arte-inteira": { art: { x: 22, y: 22, w: 586, h: 838, r: 22 } },
};

export type FrameInput = Pick<ParsedCard, "id" | "name" | "description" | "number" | "rarityInfo" | "frame" | "focus">;

/**
 * Faixa diagonal no canto superior esquerdo, na cor da borda, com o nome da carta.
 * `center` é a distância do canto interno até o meio da faixa (em x e em y);
 * `thickness` é a largura da faixa.
 */
const sash = { center: 88, thickness: 56 };
/** Linhas x + y = k que limitam a faixa (borda de dentro e de fora). */
const sashCenterK = 44 + 2 * sash.center;
const sashInnerK = sashCenterK - (sash.thickness * Math.SQRT2) / 2;
const sashOuterK = sashCenterK + (sash.thickness * Math.SQRT2) / 2;
/** Onde o nome começa nas molduras com texto, para não ficar embaixo da faixa. */
const textStartX = Math.round(sashOuterK - 50 + 16);

function escapeXml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Quebra o texto em linhas de no máximo `maxChars` caracteres (aproximação da largura). */
function wrapText(text: string, maxChars: number, maxLines: number) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    current = word.length > maxChars ? `${word.slice(0, maxChars - 1)}…` : word;
    if (lines.length === maxLines) break;
  }
  if (current && lines.length < maxLines) lines.push(current);

  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    const last = lines[maxLines - 1]!;
    lines[maxLines - 1] = `${last.slice(0, Math.max(0, maxChars - 1)).replace(/\s+\S*$/, "")}…`;
  }
  return lines;
}

/** Tamanho de fonte que faz o nome caber na largura disponível. */
function fitFontSize(text: string, maxWidth: number, maxSize: number, minSize: number) {
  const estimated = maxWidth / (Math.max(1, text.length) * 0.58);
  return Math.round(Math.min(maxSize, Math.max(minSize, estimated)));
}

function roundedMask(width: number, height: number, radius: number) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${radius}" fill="#fff"/></svg>`,
  );
}

type CropRegion = { scaledWidth: number; scaledHeight: number; left: number; top: number };

/** Calcula o recorte "cover" da arte; a máscara usa exatamente o mesmo recorte. */
async function cropRegion(art: Buffer, width: number, height: number, focus: Focus): Promise<CropRegion> {
  const meta = await sharp(art).metadata();
  const sourceWidth = meta.width ?? width;
  const sourceHeight = meta.height ?? height;
  const scale = Math.max(width / sourceWidth, height / sourceHeight);
  const scaledWidth = Math.max(width, Math.round(sourceWidth * scale));
  const scaledHeight = Math.max(height, Math.round(sourceHeight * scale));

  let left = Math.round((scaledWidth - width) / 2);
  let top = Math.round((scaledHeight - height) / 2);

  if (focus === "topo") top = 0;
  if (focus === "base") top = scaledHeight - height;
  if (focus === "auto") {
    // O sharp procura a região mais "interessante" (rostos, cores fortes, contraste).
    const { info } = await sharp(art)
      .resize(width, height, { fit: "cover", position: sharp.strategy.attention })
      .toBuffer({ resolveWithObject: true });
    left = Math.abs(info.cropOffsetLeft ?? left);
    top = Math.abs(info.cropOffsetTop ?? top);
  }

  return {
    scaledWidth,
    scaledHeight,
    left: Math.min(Math.max(0, left), scaledWidth - width),
    top: Math.min(Math.max(0, top), scaledHeight - height),
  };
}

async function cropTo(buffer: Buffer, region: CropRegion, box: Box, greyscale = false) {
  let image = sharp(buffer)
    .resize(region.scaledWidth, region.scaledHeight, { fit: "fill" })
    .extract({ left: region.left, top: region.top, width: box.w, height: box.h });
  if (greyscale) image = image.flatten({ background: "#000000" }).greyscale();
  const cropped = await image.png().toBuffer();

  // Cantos arredondados, iguais aos da janela da moldura.
  return sharp(cropped)
    .ensureAlpha()
    .composite([{ input: roundedMask(box.w, box.h, box.r), blend: "dest-in" }])
    .png()
    .toBuffer();
}

function svg(content: string) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${cardWidth}" height="${cardHeight}" viewBox="0 0 ${cardWidth} ${cardHeight}">${content}</svg>`,
  );
}

const innerClip = `<rect x="22" y="22" width="${cardWidth - 44}" height="${cardHeight - 44}" rx="22"/>`;

/** Polígono da faixa (cortado depois pela área interna da carta). */
function sashPolygon(fill: string) {
  const a = sashInnerK;
  const b = sashOuterK;
  return `<polygon points="-100,${a + 100} ${a + 100},-100 ${b + 100},-100 -100,${b + 100}" fill="${fill}"/>`;
}

/** Nome da carta ao longo da faixa, centralizado (lido de baixo para cima). */
function sashText(card: FrameInput, attrs: string) {
  const name = card.name.trim();
  if (!name) return "";
  const c = 22 + sash.center;
  // O texto tem que caber no comprimento da faixa: numa faixa a 45°, cada lado
  // encolhe o dobro da distância até o meio, então desconta a altura das letras.
  const centerLength = (sashCenterK - 44) * Math.SQRT2;
  const fits = (px: number) => name.length * px * 0.6 + name.length * 0.8 <= centerLength - px * 0.75 - 12;
  let size = 40;
  while (size > 12 && !fits(size)) size--;
  return `<text x="0" y="0" transform="translate(${c} ${c}) rotate(-45)" text-anchor="middle" dominant-baseline="central" font-family="${font}" font-size="${size}" font-weight="800" letter-spacing="0.8" ${attrs}>${escapeXml(name)}</text>`;
}

/** Faixa diagonal sólida, na cor da borda (cor da raridade), com o nome da carta. */
function stripSvg(card: FrameInput) {
  const color = card.rarityInfo.color;
  return `
  <defs>
    <clipPath id="sash-clip">${innerClip}</clipPath>
    <filter id="sash-shadow" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="6"/>
    </filter>
  </defs>
  <g clip-path="url(#sash-clip)">
    <!-- Sombra projetada na arte (para baixo e à direita): a faixa parece estar por cima da carta. -->
    <g transform="translate(5 7)" filter="url(#sash-shadow)" opacity="0.6">${sashPolygon("#000")}</g>
    ${sashPolygon(color)}
    ${sashText(card, `fill="#ffffff" stroke="#000" stroke-opacity="0.45" stroke-width="2.5" paint-order="stroke"`)}
  </g>`;
}

/** Na máscara, a faixa brilha como a borda; o texto não, para continuar legível. */
function stripMaskSvg(card: FrameInput) {
  return `
  <defs><clipPath id="sash-mask-clip">${innerClip}</clipPath></defs>
  <g clip-path="url(#sash-mask-clip)">
    ${sashPolygon("#fff")}
    ${sashText(card, `fill="#000" stroke="#000" stroke-width="2.5"`)}
  </g>`;
}

function frameBase(color: string) {
  return `
  <defs>
    <linearGradient id="frame" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${color}"/>
      <stop offset="0.55" stop-color="${color}" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#1b1d2a"/>
    </linearGradient>
  </defs>
  <rect width="${cardWidth}" height="${cardHeight}" rx="34" fill="url(#frame)"/>
  <rect x="22" y="22" width="${cardWidth - 44}" height="${cardHeight - 44}" rx="22" fill="#141625"/>`;
}

function footer(card: FrameInput, y: number) {
  return `<text x="${cardWidth / 2}" y="${y}" text-anchor="middle" font-family="${font}" font-size="17" letter-spacing="2" fill="#8d8aa6">SONARIA COLLECTOR · #${String(card.number).padStart(3, "0")}</text>`;
}

function rarityLabel(card: FrameInput) {
  return escapeXml(`${card.rarityInfo.symbol} ${card.rarityInfo.name}`);
}

/** Camadas da moldura clássica: janela de arte no topo e caixa de descrição embaixo. */
function classicLayers(card: FrameInput) {
  const color = card.rarityInfo.color;
  const label = rarityLabel(card);
  const nameSize = fitFontSize(card.name, 580 - textStartX - label.length * 13 - 24, 42, 24);
  const lines = wrapText(card.description ?? "", 42, 5);
  // Sem descrição, a arte desce e ocupa o espaço da caixa de texto.
  const art: Box = lines.length ? layouts.classica.art : { ...layouts.classica.art, h: 684 };

  const base = svg(`${frameBase(color)}
  <rect x="${art.x - 2}" y="${art.y - 2}" width="${art.w + 4}" height="${art.h + 4}" rx="${art.r + 2}" fill="${color}" fill-opacity="0.35"/>
  ${lines.length ? `<rect x="50" y="600" width="530" height="200" rx="14" fill="#1d2034"/>` : ""}`);

  const overlay = svg(`
  ${stripSvg(card)}
  <text x="${textStartX}" y="86" font-family="${font}" font-size="${nameSize}" font-weight="700" fill="#f4f1ff">${escapeXml(card.name)}</text>
  <text x="580" y="86" text-anchor="end" font-family="${font}" font-size="24" fill="${color}">${label}</text>
  ${lines.map((line, index) => `<text x="74" y="${646 + index * 32}" font-family="${font}" font-size="22" fill="#c9c6dd">${escapeXml(line)}</text>`).join("")}
  ${footer(card, cardHeight - 44)}`);

  // Máscara: a borda brilha; textos e caixa de descrição não.
  const maskBase = svg(`
  <rect width="${cardWidth}" height="${cardHeight}" fill="#000"/>
  <rect width="${cardWidth}" height="${cardHeight}" rx="34" fill="#fff"/>
  <rect x="22" y="22" width="${cardWidth - 44}" height="${cardHeight - 44}" rx="22" fill="#000"/>
  <rect x="${art.x - 2}" y="${art.y - 2}" width="${art.w + 4}" height="${art.h + 4}" rx="${art.r + 2}" fill="#8a8a8a"/>
  <rect x="${art.x}" y="${art.y}" width="${art.w}" height="${art.h}" rx="${art.r}" fill="#000"/>`);
  const maskOverlay = svg(stripMaskSvg(card));

  return { art, base, overlay, maskBase, maskOverlay };
}

/** Camadas da moldura "arte inteira": a arte ocupa a carta e os textos ficam por cima. */
function fullArtLayers(card: FrameInput) {
  const { art } = layouts["arte-inteira"];
  const color = card.rarityInfo.color;
  const label = rarityLabel(card);
  const nameSize = fitFontSize(card.name, 582 - textStartX - label.length * 13 - 24, 42, 24);
  const lines = wrapText(card.description ?? "", 44, 4);
  const panelHeight = lines.length ? 40 + lines.length * 30 : 0;
  const panelY = cardHeight - 22 - 52 - panelHeight;

  const base = svg(frameBase(color));

  const shadowText = (x: number, y: number, anchor: string, size: number, weight: string, fill: string, text: string) =>
    `<text x="${x + 2}" y="${y + 2}" text-anchor="${anchor}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="#000" fill-opacity="0.55">${text}</text>
     <text x="${x}" y="${y}" text-anchor="${anchor}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="${fill}">${text}</text>`;

  const overlay = svg(`
  <defs>
    <linearGradient id="top" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0b0a17" stop-opacity="0.85"/>
      <stop offset="1" stop-color="#0b0a17" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="bottom" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0b0a17" stop-opacity="0"/>
      <stop offset="1" stop-color="#0b0a17" stop-opacity="0.9"/>
    </linearGradient>
    <clipPath id="inner"><rect x="22" y="22" width="${cardWidth - 44}" height="${cardHeight - 44}" rx="22"/></clipPath>
  </defs>
  <g clip-path="url(#inner)">
    <rect x="22" y="22" width="${cardWidth - 44}" height="150" fill="url(#top)"/>
    <rect x="22" y="${cardHeight - 22 - 130}" width="${cardWidth - 44}" height="130" fill="url(#bottom)"/>
  </g>
  ${stripSvg(card)}
  ${shadowText(textStartX, 80, "start", nameSize, "700", "#ffffff", escapeXml(card.name))}
  ${shadowText(582, 80, "end", 24, "600", color, label)}
  ${
    lines.length
      ? `<rect x="40" y="${panelY}" width="${cardWidth - 80}" height="${panelHeight}" rx="16" fill="#0e0d1e" fill-opacity="0.78" stroke="${color}" stroke-opacity="0.4"/>
         ${lines.map((line, index) => `<text x="62" y="${panelY + 34 + index * 30}" font-family="${font}" font-size="21" fill="#e3e0f5">${escapeXml(line)}</text>`).join("")}`
      : ""
  }
  ${footer(card, cardHeight - 40)}`);

  const maskBase = svg(`
  <rect width="${cardWidth}" height="${cardHeight}" fill="#000"/>
  <rect width="${cardWidth}" height="${cardHeight}" rx="34" fill="#fff"/>
  <rect x="22" y="22" width="${cardWidth - 44}" height="${cardHeight - 44}" rx="22" fill="#000"/>`);

  // Sem brilho atrás do nome, da descrição e do rodapé, para o texto continuar legível.
  const maskOverlay = svg(`
  <rect x="22" y="22" width="${cardWidth - 44}" height="100" fill="#000"/>
  ${lines.length ? `<rect x="40" y="${panelY}" width="${cardWidth - 80}" height="${panelHeight}" rx="16" fill="#000"/>` : ""}
  <rect x="22" y="${cardHeight - 22 - 52}" width="${cardWidth - 44}" height="52" fill="#000"/>
  ${stripMaskSvg(card)}`);

  return { art, base, overlay, maskBase, maskOverlay };
}

/** Identifica a versão da carta montada: muda se arte, máscara, textos ou moldura mudarem. */
export function frameHash(card: FrameInput, art: Buffer, mask: Buffer | null) {
  return createHash("sha1")
    .update(
      JSON.stringify({
        frameVersion,
        frame: card.frame,
        focus: card.focus,
        name: card.name,
        description: card.description ?? "",
        number: card.number,
        rarity: card.rarityInfo,
      }),
    )
    .update(art)
    .update(mask ?? Buffer.alloc(0))
    .digest("hex")
    .slice(0, 10);
}

/** Área interna da moldura "borda": tudo o que fica dentro da borda colorida. */
const borderInner: Box = { x: 22, y: 22, w: cardWidth - 44, h: cardHeight - 44, r: 22 };

/**
 * Moldura "borda" (padrão): só a borda na cor da raridade e a arte preenchendo todo
 * o interior, sem textos. Se a proporção da arte for diferente da carta (5:7), as
 * pontas são cortadas; `focus` escolhe que parte manter (centro, topo, base ou auto).
 */
async function renderBorderCard(card: FrameInput, art: Buffer, mask: Buffer | null) {
  const box = borderInner;
  const region = await cropRegion(art, box.w, box.h, card.focus);

  const image = await sharp(svg(frameBase(card.rarityInfo.color)))
    .composite([
      { input: await cropTo(art, region, box), left: box.x, top: box.y },
      { input: svg(stripSvg(card)), left: 0, top: 0 },
    ])
    .png()
    .toBuffer();

  // Máscara: a borda brilha; dentro, vale a máscara da arte, com o mesmo recorte.
  const maskComposites: OverlayOptions[] = mask
    ? [{ input: await cropTo(mask, region, box, true), left: box.x, top: box.y }]
    : [];

  const maskImage = await sharp(
    svg(`
  <rect width="${cardWidth}" height="${cardHeight}" fill="#000"/>
  <rect width="${cardWidth}" height="${cardHeight}" rx="34" fill="#fff"/>
  <rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="${box.r}" fill="#000"/>`),
  )
    .composite([...maskComposites, { input: svg(stripMaskSvg(card)), left: 0, top: 0 }])
    .flatten({ background: "#000000" })
    .greyscale()
    .png()
    .toBuffer();

  return { image, mask: maskImage };
}

/** Monta a carta com moldura e a máscara holográfica (PNG 630×882). */
export async function renderFramedCard(card: FrameInput, art: Buffer, mask: Buffer | null) {
  if (card.frame === "nenhuma") throw new Error("Carta sem moldura não precisa ser montada.");
  if (card.frame === "borda") return renderBorderCard(card, art, mask);

  const layers = card.frame === "arte-inteira" ? fullArtLayers(card) : classicLayers(card);
  const box = layers.art;
  const region = await cropRegion(art, box.w, box.h, card.focus);

  const artLayer = await cropTo(art, region, box);
  const image = await sharp(layers.base)
    .composite([
      { input: artLayer, left: box.x, top: box.y },
      { input: layers.overlay, left: 0, top: 0 },
    ])
    .png()
    .toBuffer();

  const maskComposites: OverlayOptions[] = [];
  if (mask) {
    const maskLayer = await cropTo(mask, region, box, true);
    maskComposites.push({ input: maskLayer, left: box.x, top: box.y });
  }
  maskComposites.push({ input: layers.maskOverlay, left: 0, top: 0 });

  const maskImage = await sharp(layers.maskBase)
    .composite(maskComposites)
    .flatten({ background: "#000000" })
    .greyscale()
    .png()
    .toBuffer();

  return { image, mask: maskImage };
}
