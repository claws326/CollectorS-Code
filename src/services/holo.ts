import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { frameCount, holoHeight, holoWidth, renderHoloGif, renderVersion } from "../holo/render.js";
import type { CatalogCard } from "./catalog.js";
import { watermarkedCard, watermarkVersion } from "./marca.js";
import { fetchStorageFile } from "./supabase.js";

// Os efeitos ficam em src/holo/efeitos.ts. Aqui só buscamos as imagens e guardamos o GIF em cache.

const cacheDir = join(process.cwd(), ".cache", "holo");
const memoryCache = new Map<string, Buffer>();
const inFlight = new Map<string, Promise<Buffer>>();

/** Muda sempre que a imagem, a máscara, o holo-type ou o motor mudam. */
function cacheKey(card: CatalogCard) {
  const hash = createHash("sha1")
    .update(
      [
        renderVersion,
        `marca${watermarkVersion}`,
        card.imagePath,
        card.maskPath ?? "",
        card.holoType.join(","),
        card.rarityInfo.color,
        `${holoWidth}x${holoHeight}x${frameCount}`,
      ].join("|"),
    )
    .digest("hex")
    .slice(0, 12);
  return `${card.id}-${hash}`;
}

async function renderGif(card: CatalogCard) {
  const art = await fetchStorageFile(card.imagePath);
  const mask = card.maskPath ? await fetchStorageFile(card.maskPath) : null;
  return renderHoloGif({
    id: card.id,
    art: await watermarkedCard(art.body),
    mask: mask?.body ?? null,
    holoType: card.holoType,
    rarityColor: card.rarityInfo.color,
  });
}

/** GIF holográfico da carta, com cache em memória e em disco (.cache/holo). */
export async function getHoloGif(card: CatalogCard): Promise<Buffer> {
  const key = cacheKey(card);

  const cached = memoryCache.get(key);
  if (cached) return cached;

  const pending = inFlight.get(key);
  if (pending) return pending;

  const task = (async () => {
    const file = join(cacheDir, `${key}.gif`);
    const fromDisk = await readFile(file).catch(() => null);
    if (fromDisk) return fromDisk;

    const gif = await renderGif(card);
    await mkdir(cacheDir, { recursive: true });
    await writeFile(file, gif).catch((error) => {
      console.warn("Não consegui salvar o GIF em cache:", error);
    });
    return gif;
  })();

  inFlight.set(key, task);
  try {
    const gif = await task;
    if (memoryCache.size > 60) {
      const oldest = memoryCache.keys().next().value;
      if (oldest) memoryCache.delete(oldest);
    }
    memoryCache.set(key, gif);
    return gif;
  } finally {
    inFlight.delete(key);
  }
}
