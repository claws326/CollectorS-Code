import sharp from "sharp";
import { fetchStorageFile } from "../services/supabase.js";

// Versões reduzidas das cartas para o navegador. O site nunca recebe a carta em tamanho cheio
// (630 × 882), muito menos a arte original: só estas cópias menores, em WebP.

/** Largura em pixels de cada versão (a altura segue a proporção 5:7). */
const widths = {
  /** Grade do inventory e listas. */
  grade: 320,
  /** Carta aberta, pacote, mostruário e álbum. */
  carta: 480,
} as const;

export type MediaSize = keyof typeof widths;

export function isMediaSize(value: string | null): value is MediaSize {
  return value !== null && Object.hasOwn(widths, value);
}

const cache = new Map<string, Promise<Buffer>>();
const cacheMaxEntries = 400;

async function render(path: string, size: MediaSize) {
  const file = await fetchStorageFile(path);
  return sharp(file.body).resize({ width: widths[size], withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
}

/** Imagem reduzida, com cache em memória (os nomes no bucket mudam quando a carta muda). */
export function reducedImage(path: string, size: MediaSize) {
  const key = `${size}:${path}`;
  const cached = cache.get(key);
  if (cached) return cached;

  if (cache.size >= cacheMaxEntries) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  const task = render(path, size);
  cache.set(key, task);
  // Uma falha (ex.: Supabase fora do ar) não fica guardada.
  task.catch(() => cache.delete(key));
  return task;
}
