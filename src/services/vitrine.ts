import sharp from "sharp";
import { getCard, isObtainable, type CatalogCard } from "./catalog.js";
import { watermarkedCard } from "./marca.js";
import type { ProfileSettings } from "./profile.js";
import { fetchStorageFile } from "./supabase.js";
import { backgroundSvg, displaySlots } from "./vitrine-desenho.js";

// Imagens do banner e do Display para o Discord (/perfil, /banner e /display).
// Cada carta passa por marca.ts (cópia pequena) antes de entrar na imagem, como em todo envio do bot.
// O fundo e a estampa vêm de vitrine-desenho.ts (uma cópia aproximada do visual do site).

export const bannerSize = { width: 960, height: 240 } as const;
export const displaySize = { width: 720, height: 420 } as const;

/** Banner: o fundo e a estampa do banner. */
export function bannerImage(profile: Pick<ProfileSettings, "banner" | "look">) {
  return sharp(backgroundSvg(bannerSize.width, bannerSize.height, profile.banner, profile.look.estampa)).png().toBuffer();
}

type Slot = "leftId" | "cardId" | "rightId";

/**
 * Cartas do Display que podem aparecer. No canal (isPrivate false), carta especial, desligada ou que
 * ainda não estreou fica de fora; na resposta particular, a própria pessoa vê as dela.
 */
export function displayCards(profile: Pick<ProfileSettings, "showcase" | "look">, isPrivate: boolean) {
  const slots: Slot[] = profile.look.disposicao === "uma" ? ["cardId"] : ["leftId", "rightId", "cardId"];
  return slots.flatMap((slot) => {
    const id = profile.showcase[slot];
    const card = id ? getCard(id) : undefined;
    const visible = isPrivate ? Boolean(card?.active) : isObtainable(card);
    return card && visible ? [{ slot, card }] : [];
  });
}

/** Display: o fundo, a estampa e as cartas na disposição escolhida. null = sem nenhuma carta para mostrar. */
export async function displayImage(profile: Pick<ProfileSettings, "showcase" | "look">, isPrivate: boolean) {
  const cards = displayCards(profile, isPrivate);
  if (!cards.length) return null;
  const { width, height } = displaySize;
  const places = displaySlots(profile.look.disposicao, width, height) as Partial<Record<Slot, { x: number; y: number; w: number; h: number }>>;
  const layers = await Promise.all(
    cards.map(async ({ slot, card }) => {
      const place = places[slot];
      if (!place) return null;
      return { input: await smallCard(card, place.w, place.h), left: Math.round(place.x), top: Math.round(place.y) };
    }),
  );
  return sharp(backgroundSvg(width, height, profile.showcase.background, profile.look["estampa-display"]))
    .composite(layers.filter((layer) => layer !== null))
    .png()
    .toBuffer();
}

/** Carta pequena e marcada, com os cantos arredondados. */
async function smallCard(card: CatalogCard, width: number, height: number) {
  const file = await fetchStorageFile(card.imagePath);
  const corner = Math.round(width * 0.05);
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${corner}" ry="${corner}"/></svg>`);
  return sharp(await watermarkedCard(file.body))
    .resize(width, height, { fit: "cover" })
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
}
