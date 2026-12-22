import { supabase } from "./supabase.js";

const discordIdPattern = /^\d{1,20}$/;
const cardIdPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export class FavoriteError extends Error {
  constructor(readonly code: "CARD_NOT_OWNED" | "INVALID_INPUT") {
    super(code);
    this.name = "FavoriteError";
  }
}

/** Quantas pessoas favoritaram cada carta (cartas sem favoritos ficam de fora). */
export async function getFavoriteCounts(cardIds?: string[]): Promise<Map<string, number>> {
  let query = supabase.from("card_favorite_counts").select("card_id, favorites");
  if (cardIds) query = query.in("card_id", cardIds);
  const { data, error } = await query;
  if (error) throw error;
  return new Map((data ?? []).map((row) => [row.card_id as string, row.favorites as number]));
}

/** Cartas favoritas da pessoa, da mais recente para a mais antiga. */
export async function getUserFavorites(userId: string): Promise<string[]> {
  if (!discordIdPattern.test(userId)) throw new FavoriteError("INVALID_INPUT");
  const { data, error } = await supabase
    .from("user_favorites")
    .select("card_id")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((row) => row.card_id as string);
}

/** Marca ou desmarca a carta como favorita. Devolve o novo estado e o total de favoritos dela. */
export async function toggleFavorite(userId: string, cardId: string) {
  if (!discordIdPattern.test(userId) || !cardIdPattern.test(cardId)) throw new FavoriteError("INVALID_INPUT");

  const { data, error } = await supabase.rpc("toggle_favorite", { p_user_id: userId, p_card_id: cardId });
  if (error) {
    if (error.message?.includes("CARD_NOT_OWNED")) throw new FavoriteError("CARD_NOT_OWNED");
    throw error;
  }
  const row = (Array.isArray(data) ? data[0] : data) as { favorited: boolean; favorites: number };
  return { favorited: row.favorited, favorites: row.favorites };
}
