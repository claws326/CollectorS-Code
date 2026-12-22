import { parseBackground } from "./backgrounds.js";
import { getAlbum, type Album } from "./catalog.js";
import { canUseItem } from "./itens.js";
import { supabase } from "./supabase.js";

// Arrumação de cada álbum por pessoa. Coordenadas em % da LARGURA da página do álbum
// (a página tem proporção 4:3, então y vai até 75): a mesma arrumação serve em
// qualquer tamanho de tela.

export const pageHeight = 75;
/** Altura da carta = largura × 1,4 (proporção 5:7). */
export const cardRatio = 1.4;
export const minCardWidth = 4;
export const maxCardWidth = 60;

export type SlotLayout = { x: number; y: number; w: number; z: number };
export type AlbumLayout = Record<string, SlotLayout>;

export class AlbumError extends Error {
  constructor(readonly code: "ALBUM_NOT_FOUND" | "INVALID_LAYOUT") {
    super(code);
    this.name = "AlbumError";
  }
}

/** Chaves válidas das vagas: o id de cada carta e "#n" para as vagas ainda sem carta. */
export function slotKeys(album: Album) {
  const keys = [...album.cardIds];
  for (let index = album.cardIds.length; index < album.size; index++) keys.push(`#${index + 1}`);
  return keys;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round = (value: number) => Math.round(value * 100) / 100;

/** Valida e ajusta o layout enviado pela página: só vagas do álbum, números dentro da página. */
export function sanitizeLayout(album: Album, raw: unknown): AlbumLayout {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new AlbumError("INVALID_LAYOUT");
  const valid = new Set(slotKeys(album));
  const layout: AlbumLayout = {};

  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!valid.has(key)) continue;
    const slot = value as Partial<Record<keyof SlotLayout, unknown>>;
    const numbers = [slot?.x, slot?.y, slot?.w, slot?.z];
    if (!numbers.every((n) => typeof n === "number" && Number.isFinite(n))) throw new AlbumError("INVALID_LAYOUT");

    const w = clamp(slot.w as number, minCardWidth, maxCardWidth);
    layout[key] = {
      w: round(w),
      x: round(clamp(slot.x as number, 0, 100 - w)),
      y: round(clamp(slot.y as number, 0, pageHeight - w * cardRatio)),
      z: Math.round(clamp(slot.z as number, 0, 999)),
    };
  }
  return layout;
}

export type SavedAlbum = { layout: AlbumLayout; background: string | null };

/** Arrumação e fundo salvos da pessoa, por álbum (álbuns que ela nunca mexeu ficam de fora). */
export async function getSavedAlbums(userId: string): Promise<Record<string, SavedAlbum>> {
  const { data, error } = await supabase.from("user_albums").select("album_id, layout, background").eq("user_id", userId);
  if (error) throw error;
  return Object.fromEntries(
    (data ?? []).map((row) => [row.album_id as string, { layout: row.layout as AlbumLayout, background: row.background as string | null }]),
  );
}

/** Salva a arrumação e/ou o fundo (só os campos enviados). Layout vazio = arrumação automática. */
export async function saveAlbum(userId: string, albumId: string, input: { layout?: unknown; background?: unknown }) {
  const album = getAlbum(albumId);
  if (!album) throw new AlbumError("ALBUM_NOT_FOUND");

  const row: Record<string, unknown> = { user_id: userId, album_id: albumId, updated_at: new Date().toISOString() };
  if ("layout" in input) row.layout = input.layout === null ? {} : sanitizeLayout(album, input.layout);
  if ("background" in input) {
    try {
      row.background = parseBackground(input.background);
    } catch {
      throw new AlbumError("INVALID_LAYOUT");
    }
    if (!(await canUseItem(userId, row.background as string | null))) throw new AlbumError("INVALID_LAYOUT");
  }

  const { data, error } = await supabase.from("user_albums").upsert(row).select("layout, background").single();
  if (error) throw error;
  return { layout: data.layout as AlbumLayout, background: data.background as string | null };
}
