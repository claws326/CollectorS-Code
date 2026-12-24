import { env } from "../env.js";
import { isMissing, NotReadyError } from "./banco.js";
import { backgroundPresets } from "./backgrounds.js";
import { earnedPieces, testReward } from "./pecas.js";
import type { Backup } from "./teste-fechado.js";
import { supabase } from "./supabase.js";

// Carta especial ("special": true no catálogo): não sai em pacote, e o Pedro entrega à mão
// (npm run carta:entregar). Quem não tem não vê nada dela.

export type GrantResult = "entregue" | "ja-tinha" | "nunca-entrou";

/** withTestReward: junto vão a moldura e o título do primeiro teste. */
export async function grantCard(userId: string, cardId: string, withTestReward: boolean): Promise<GrantResult> {
  const { data, error } = await supabase.rpc("grant_card", { p_user_id: userId, p_card_id: cardId, p_reward: withTestReward ? testReward.id : null });
  if (error) {
    if (isMissing(error)) throw new NotReadyError();
    if (error.message?.includes("UNKNOWN_USER")) return "nunca-entrou";
    throw error;
  }
  return data ? "entregue" : "ja-tinha";
}

/** Desfaz uma entrega. false = a pessoa não tinha a carta. */
export async function revokeCard(userId: string, cardId: string, withTestReward: boolean) {
  const { data, error } = await supabase.rpc("revoke_card", {
    p_user_id: userId,
    p_card_id: cardId,
    p_reward: withTestReward ? testReward.id : null,
    p_piece: withTestReward ? "primeiro-teste" : null,
  });
  if (error) throw isMissing(error) ? new NotReadyError() : error;
  return Boolean(data);
}

export type ResetCounts = { people: number; cards: number; points: number; packs: number; rewards: number };

/**
 * Zera as coleções de todo mundo, menos as cartas de keep. apply: false só conta.
 * expectedCards: total de cartas da cópia de segurança; se mudou depois dela, o banco recusa.
 */
export async function resetCollections(options: { keep: string[]; apply: boolean; expectedCards: number | null }): Promise<ResetCounts> {
  const { data, error } = await supabase.rpc("reset_collections", {
    p_timezone: env.PACK_TIME_ZONE,
    p_keep: options.keep,
    p_apply: options.apply,
    p_expected_cards: options.expectedCards,
    // Os fundos de prêmio também: o fundo da página fica na coluna look, junto das peças.
    p_earned: [...earnedPieces, ...backgroundPresets.filter((preset) => preset.id.startsWith("premio-")).map((preset) => `preset:${preset.id}`)],
  });
  if (error) throw isMissing(error) ? new NotReadyError() : error;
  return (Array.isArray(data) ? data[0] : data) as ResetCounts;
}

/** Junta a cópia de segurança com o que existe hoje, sem tirar nada. apply: false só conta. */
export async function restoreCollections(tables: Backup["tabelas"], apply: boolean) {
  const { data, error } = await supabase.rpc("restore_collections", { p_tables: tables, p_apply: apply });
  if (error) throw isMissing(error) ? new NotReadyError() : error;
  return (Array.isArray(data) ? data[0] : data) as { people: number; cards: number; skipped: number };
}
