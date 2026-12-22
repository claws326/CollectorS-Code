import { createHash } from "node:crypto";
import gifenc from "gifenc";
import sharp from "sharp";
import { embedImageWidth } from "../services/marca.js";
import { mulberry32, parseHex, type Pixel, type RenderEnv } from "./camadas.js";
import { layersOf, resolveHolo, type HoloKeyword } from "./efeitos.js";

// Gera o GIF holográfico de uma carta. Não depende do .env (usado pelo bot e pelos scripts).

const { GIFEncoder, quantize, applyPalette } = gifenc;

// Pequeno de propósito: no Discord qualquer pessoa pode salvar o GIF (veja src/services/marca.ts).
// Aumentar quadros ou tamanho deixa o arquivo maior
// (limite de upload do Discord: 10 MB por mensagem em servidores sem boost).
export const holoWidth = 240;
export const holoHeight = 336;
export const frameCount = 16;
const frameDelayMs = 80;
/** Aumente ao mudar o motor, para descartar os GIFs antigos do cache. */
export const renderVersion = 4;

export type HoloRenderInput = {
  /** ID da carta: define a "semente" do efeito (direção, posições das partículas...). */
  id: string;
  art: Buffer;
  mask: Buffer | null;
  holoType: readonly HoloKeyword[];
  rarityColor: string;
};

const TAU = Math.PI * 2;

async function loadLayers(art: Buffer, maskFile: Buffer | null) {
  const base = await sharp(art)
    .resize(holoWidth, holoHeight, { fit: "cover" })
    .removeAlpha()
    .raw()
    .toBuffer();

  let mask: Uint8Array;
  if (maskFile) {
    mask = await sharp(maskFile)
      .resize(holoWidth, holoHeight, { fit: "cover" })
      .flatten({ background: "#000000" })
      .toColourspace("b-w")
      .raw()
      .toBuffer();
  } else {
    // Sem máscara: brilho uniforme e mais fraco na carta inteira.
    mask = new Uint8Array(holoWidth * holoHeight).fill(85);
  }
  return { base: new Uint8Array(base), mask };
}

/** Quadros RGBA do efeito (antes de virar GIF). */
export async function renderHoloFrames(input: HoloRenderInput) {
  const { base, mask } = await loadLayers(input.art, input.mask);
  const plan = resolveHolo(input.holoType);
  const digest = createHash("sha256").update(input.id).digest();

  const env: RenderEnv = {
    width: holoWidth,
    height: holoHeight,
    base,
    random: mulberry32(digest.readUInt32LE(0)),
    angle: (20 + (digest[4]! / 255) * 50) * (Math.PI / 180),
    rarityColor: parseHex(input.rarityColor),
  };
  const layers = plan.effects.flatMap(layersOf).map((layer) => layer(env));

  const pixels = holoWidth * holoHeight;
  const p: Pixel = { x: 0, y: 0, u: 0, v: 0, i: 0, s: 0, r: 0, g: 0, b: 0 };
  const frames: Uint8ClampedArray[] = [];

  for (let frame = 0; frame < frameCount; frame++) {
    const t = frame / frameCount;
    const pulse = plan.pulse
      ? plan.pulse.minimo + (1 - plan.pulse.minimo) * (0.5 - 0.5 * Math.cos(TAU * t * plan.pulse.ciclos))
      : 1;
    const strength = plan.strength * pulse;
    for (const layer of layers) layer.frame?.(t);

    const out = new Uint8ClampedArray(pixels * 4);
    for (let y = 0; y < holoHeight; y++) {
      for (let x = 0; x < holoWidth; x++) {
        const i = y * holoWidth + x;
        const source = i * 3;
        p.x = x;
        p.y = y;
        p.u = x / holoWidth;
        p.v = y / holoHeight;
        p.i = i;
        p.s = (mask[i]! / 255) * strength;
        p.r = base[source]!;
        p.g = base[source + 1]!;
        p.b = base[source + 2]!;

        if (p.s > 0.004) {
          for (const layer of layers) layer.pixel(p, t);
        }

        const target = i * 4;
        out[target] = p.r;
        out[target + 1] = p.g;
        out[target + 2] = p.b;
        out[target + 3] = 255;
      }
    }
    frames.push(out);
  }

  return { base, frames };
}

/**
 * Uma paleta única para todos os quadros (evita cintilação). As cores são
 * agrupadas e pesadas pela raiz da frequência, para que detalhes pequenos
 * (olhos, brilhos, sóis) não sejam engolidos pelas áreas grandes.
 */
function buildPalette(base: Uint8Array, frames: Uint8ClampedArray[], pixels: number) {
  const bins = new Map<number, [number, number, number, number]>();
  for (let index = 0; index < frames.length; index += 3) {
    const frame = frames[index]!;
    for (let pixel = 0; pixel < pixels; pixel++) {
      const offset = pixel * 4;
      const r = frame[offset]!;
      const g = frame[offset + 1]!;
      const b = frame[offset + 2]!;
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      const bin = bins.get(key);
      if (bin) {
        bin[0] += r;
        bin[1] += g;
        bin[2] += b;
        bin[3]++;
      } else {
        bins.set(key, [r, g, b, 1]);
      }
    }
  }

  const weighted: number[] = [];
  for (const [r, g, b, count] of bins.values()) {
    const weight = Math.ceil(Math.sqrt(count));
    const color = [Math.round(r / count), Math.round(g / count), Math.round(b / count), 255];
    for (let repeat = 0; repeat < weight; repeat++) weighted.push(...color);
  }
  // 64 cores reservadas para a arte original (áreas sem holo ficam fiéis).
  const baseRgba = new Uint8Array(pixels * 4);
  for (let pixel = 0; pixel < pixels; pixel++) {
    baseRgba.set(base.subarray(pixel * 3, pixel * 3 + 3), pixel * 4);
    baseRgba[pixel * 4 + 3] = 255;
  }
  return [...quantize(baseRgba, 64), ...quantize(Uint8Array.from(weighted), 191)];
}

// Dithering ordenado (Bayer 4x4): suaviza as faixas de cor dos gradientes
// sem o "chiado" que mudaria de um quadro para o outro.
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((value) => (value - 7.5) * 1.6);

function orderedDither(rgba: Uint8ClampedArray) {
  for (let y = 0; y < holoHeight; y++) {
    for (let x = 0; x < holoWidth; x++) {
      const offset = (y * holoWidth + x) * 4;
      const delta = bayer[(y & 3) * 4 + (x & 3)]!;
      rgba[offset] = rgba[offset]! + delta;
      rgba[offset + 1] = rgba[offset + 1]! + delta;
      rgba[offset + 2] = rgba[offset + 2]! + delta;
    }
  }
}

export async function renderHoloGif(input: HoloRenderInput): Promise<Buffer> {
  const { base, frames } = await renderHoloFrames(input);
  return encodeHoloGif(base, frames);
}

/** Põe a faixa transparente à direita da carta (mesma largura das embeds sem holo). */
function widen(indexed: Uint8Array, transparentIndex: number) {
  const wide = new Uint8Array(embedImageWidth * holoHeight).fill(transparentIndex);
  for (let y = 0; y < holoHeight; y++) {
    wide.set(indexed.subarray(y * holoWidth, (y + 1) * holoWidth), y * embedImageWidth);
  }
  return wide;
}

/** Transforma os quadros em GIF. Atenção: altera os quadros (dithering). */
export function encodeHoloGif(base: Uint8Array, frames: Uint8ClampedArray[]): Buffer {
  const palette = buildPalette(base, frames, holoWidth * holoHeight);

  // Uma cor a mais, só para a faixa transparente (não entra na escolha de cores da carta).
  const transparentIndex = palette.length;
  const fullPalette = [...palette, [0, 0, 0]];

  const encoder = GIFEncoder();
  frames.forEach((rgba, index) => {
    orderedDither(rgba);
    encoder.writeFrame(widen(applyPalette(rgba, palette), transparentIndex), embedImageWidth, holoHeight, {
      palette: fullPalette,
      transparent: true,
      transparentIndex,
      delay: frameDelayMs,
      ...(index === 0 ? { repeat: 0 } : {}),
    });
  });
  encoder.finish();
  return Buffer.from(encoder.bytes());
}
