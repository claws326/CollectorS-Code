import { env } from "../env.js";
import { isMissing, NotReadyError } from "./banco.js";
import { activeCards, catalog, getCard, isObtainable } from "./catalog.js";
import { ownsCard } from "./collection.js";
import { count } from "./historico.js";
import { nextItem } from "./itens.js";
import { supabase } from "./supabase.js";

// Repetidas viram pontos: cada carta repetida enche 1 ponto da barra (função open_pack, no banco).
// Barra cheia, a pessoa troca por uma carta que escolheu entre as que faltam.
// A contagem de cópias não muda: trocar pontos não tira nenhuma carta.

export type Progress = {
  points: number;
  /** Pontos para trocar por uma carta (pointsPerCard, em catalog/cards.json). */
  goal: number;
  /** Carta escolhida, ou null se falta escolher. */
  target: string | null;
  /** Com todas as cartas: o próximo item de perfil. null = faltam cartas, ou não há mais itens. */
  item: { id: string; kind: string; value: string; name: string; nameEn: string } | null;
};

export class TargetError extends Error {
  constructor(readonly code: "INVALID_CARD" | "CARD_OWNED" | "NOT_ENOUGH_POINTS" | "CHANGED") {
    super(code);
    this.name = "TargetError";
  }
}

/** Pontos e carta escolhida. null = falta a migração 011 (a tela esconde a barra). */
export async function getProgress(userId: string, owned: { has(id: string): boolean }): Promise<Progress | null> {
  const { data, error } = await supabase
    .from("user_progress")
    .select("points, target_card_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  const target = data?.target_card_id as string | null | undefined;
  return {
    points: data?.points ?? 0,
    goal: catalog.pointsPerCard,
    // Se a carta saiu num pacote (ou saiu do catálogo), é hora de escolher outra.
    target: target && isObtainable(getCard(target)) && !owned.has(target) ? target : null,
    item: await nextItem(userId, owned),
  };
}

/** Teto da barra: com a coleção completa não há o que buscar, então ela para cheia e guarda. */
export function pointsCap(owned: { has(id: string): boolean }) {
  return activeCards().every((card) => owned.has(card.id)) ? catalog.pointsPerCard : null;
}

export async function setTarget(userId: string, cardId: unknown) {
  if (typeof cardId !== "string" || !isObtainable(getCard(cardId))) throw new TargetError("INVALID_CARD");
  if (await ownsCard(userId, cardId)) throw new TargetError("CARD_OWNED");
  const { error } = await supabase.rpc("set_target", { p_user_id: userId, p_card_id: cardId, p_timezone: env.PACK_TIME_ZONE });
  if (error) throw isMissing(error) ? new NotReadyError() : error;
  count({ [`escolheu:${cardId}`]: 1 });
}

/**
 * Troca os pontos pela carta escolhida. expectedPoints é o que a tela mostrava: se dois cliques
 * chegarem juntos, o segundo não bate mais com o banco e é recusado.
 */
export async function redeemTarget(user: { id: string; userName: string; displayName: string | null }, cardId: unknown, expectedPoints: unknown) {
  const card = typeof cardId === "string" ? getCard(cardId) : undefined;
  if (!isObtainable(card) || !Number.isInteger(expectedPoints)) throw new TargetError("INVALID_CARD");
  const { error } = await supabase.rpc("redeem_target", {
    p_user_id: user.id,
    p_card_id: card.id,
    p_cost: catalog.pointsPerCard,
    p_expected_points: expectedPoints,
    p_timezone: env.PACK_TIME_ZONE,
    p_user_name: user.userName,
    p_display_name: user.displayName,
  });
  if (error) {
    if (isMissing(error)) throw new NotReadyError();
    if (error.message?.includes("NOT_ENOUGH_POINTS")) throw new TargetError("NOT_ENOUGH_POINTS");
    if (error.message?.includes("TARGET_OWNED")) throw new TargetError("CARD_OWNED");
    if (error.message?.includes("TARGET_CHANGED")) throw new TargetError("CHANGED");
    throw error;
  }
  return card;
}
