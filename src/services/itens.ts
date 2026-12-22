import { count } from "./historico.js";
import { isMissing, NotReadyError } from "./banco.js";
import { activeCards, catalog } from "./catalog.js";
import { getRewards } from "./premios.js";
import { supabase } from "./supabase.js";

// Itens de perfil para quem já tem todas as cartas: a barra cheia vira um item, em ordem fixa e à vista,
// sem sorteio. A troca nunca é automática: a pessoa pode guardar as repetidas para as próximas cartas.
// Fica gravado em user_rewards ("item:<id>"). Entrou carta nova, a barra volta a valer para cartas.

export const profileItems = [
  { id: "item:lua-vermelha", kind: "fundo", value: "preset:premio-lua-vermelha", name: "Lua Vermelha", nameEn: "Red Moon" },
  { id: "item:escamas", kind: "moldura", value: "escamas", name: "Escamas", nameEn: "Scales" },
  { id: "item:mare-alta", kind: "fundo", value: "preset:premio-mare-alta", name: "Maré Alta", nameEn: "High Tide" },
] as const;

export class ItemError extends Error {
  constructor(readonly code: "NOT_AVAILABLE" | "NOT_ENOUGH_POINTS" | "CHANGED") {
    super(code);
    this.name = "ItemError";
  }
}

/** Próximo item da pessoa, ou null se ainda faltam cartas ou se ela já tem todos. */
export async function nextItem(userId: string, owned: { has(id: string): boolean }) {
  if (!activeCards().every((card) => owned.has(card.id))) return null;
  const rewards = await getRewards(userId);
  return profileItems.find((item) => !rewards.has(item.id)) ?? null;
}

/** Fundo que é prêmio só pode ser usado por quem ganhou (a moldura é conferida em pecas.ts). */
export async function canUseItem(userId: string, value: string | null) {
  const item = profileItems.find((entry) => entry.value === value);
  return !item || (await getRewards(userId)).has(item.id);
}

/** Troca a barra cheia pelo próximo item. expectedPoints: o que a tela mostrava (o segundo clique junto é recusado). */
export async function redeemItem(userId: string, owned: { has(id: string): boolean }, itemId: unknown, expectedPoints: unknown) {
  const item = await nextItem(userId, owned);
  if (!item || item.id !== itemId || !Number.isInteger(expectedPoints)) throw new ItemError("NOT_AVAILABLE");
  const { error } = await supabase.rpc("redeem_item", {
    p_user_id: userId,
    p_item_id: item.id,
    p_cost: catalog.pointsPerCard,
    p_expected_points: expectedPoints,
  });
  if (error) {
    if (isMissing(error)) throw new NotReadyError();
    if (error.message?.includes("NOT_ENOUGH_POINTS")) throw new ItemError("NOT_ENOUGH_POINTS");
    if (error.message?.includes("ITEM_CHANGED")) throw new ItemError("CHANGED");
    throw error;
  }
  count({ [item.id]: 1 });
}
