import { catalog, type Album } from "./catalog.js";
import type { OpenedPack } from "./collection.js";

/** Resumo do fim do pacote (Discord e página): cartas novas e a coleção mais perto de completar. */
export type PackSummary = {
  newCards: number;
  repeated: number;
  /** Só conta as cartas que já existem: vaga "Em breve" não aparece como falta. null = nada em andamento. */
  album: { album: Album; have: number; total: number } | null;
};

export function packSummary(opened: OpenedPack): PackSummary {
  const albums = catalog.albums
    .map((album) => ({ album, have: album.cardIds.filter((id) => opened.owned.has(id)).length, total: album.cardIds.length }))
    .filter((entry) => entry.have > 0 && entry.have < entry.total)
    .sort((a, b) => b.have / b.total - a.have / a.total);
  return {
    newCards: opened.cards.filter((entry) => entry.quantity === 1).length,
    repeated: opened.repeated,
    album: albums[0] ?? null,
  };
}
