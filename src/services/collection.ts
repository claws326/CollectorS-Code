import { env } from "../env.js";
import { activeCards, compareCards, getCard, testMode, type CatalogCard } from "./catalog.js";
import { supabase } from "./supabase.js";
import { localDate, nextMidnight } from "./time.js";

export const cardsPerPack = 3;

export type PackErrorCode =
  | "PACK_ALREADY_OPENED"
  | "NOT_ENOUGH_NEW_CARDS"
  | "INVALID_DISCORD_USER_ID";

export class PackError extends Error {
  constructor(readonly code: PackErrorCode) {
    super(code);
    this.name = "PackError";
  }
}

const discordIdPattern = /^\d{1,20}$/;

function assertUserId(userId: string) {
  if (!discordIdPattern.test(userId)) {
    throw new PackError("INVALID_DISCORD_USER_ID");
  }
}

export type OwnedEntry = {
  card: CatalogCard;
  /** Quantas cópias a pessoa tem (1 ou mais). */
  quantity: number;
  obtainedAt: string;
};

/** Cartas que a pessoa possui (cartas removidas do catálogo são ignoradas). */
export async function getCollection(userId: string): Promise<OwnedEntry[]> {
  assertUserId(userId);

  const pageSize = 1000;
  const rows: { card_id: string; card_count: number; first_obtained_at: string }[] = [];

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from("user_cards")
      .select("card_id, card_count, first_obtained_at")
      .eq("user_id", userId)
      .order("card_id", { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }

  return rows
    .map((row) => ({ card: getCard(row.card_id), quantity: row.card_count, obtainedAt: row.first_obtained_at }))
    .filter((entry): entry is OwnedEntry => Boolean(entry.card))
    .sort((a, b) => compareCards(a.card, b.card));
}

export async function ownsCard(userId: string, cardId: string) {
  assertUserId(userId);
  const { data, error } = await supabase
    .from("user_cards")
    .select("card_id")
    .eq("user_id", userId)
    .eq("card_id", cardId)
    .maybeSingle();

  if (error) throw error;
  return Boolean(data);
}

export type PackStatus = {
  available: boolean;
  claimDay: string;
  nextResetAt: string;
  timeZone: string;
};

export async function getPackStatus(userId: string): Promise<PackStatus> {
  assertUserId(userId);
  const claimDay = localDate(env.PACK_TIME_ZONE);

  const { data, error } = await supabase
    .from("user_daily_pack")
    .select("last_pack_day")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;

  // Datas no formato AAAA-MM-DD: dá para comparar como texto.
  const lastPackDay: string | null = data?.last_pack_day ?? null;
  return {
    // No modo de teste (npm run start:teste), dá para abrir pacotes sem esperar.
    available: testMode || !lastPackDay || lastPackDay < claimDay,
    claimDay,
    nextResetAt: nextMidnight(env.PACK_TIME_ZONE).toISOString(),
    timeZone: env.PACK_TIME_ZONE,
  };
}

function pickRandom<T>(items: T[], count: number) {
  const pool = [...items];
  for (let index = pool.length - 1; index > 0; index--) {
    const swap = Math.floor(Math.random() * (index + 1));
    [pool[index], pool[swap]] = [pool[swap]!, pool[index]!];
  }
  return pool.slice(0, count);
}

function packErrorFrom(error: { message?: string } | null): PackError | null {
  const message = error?.message ?? "";
  if (message.includes("PACK_ALREADY_OPENED")) return new PackError("PACK_ALREADY_OPENED");
  if (message.includes("NOT_ENOUGH_NEW_CARDS")) return new PackError("NOT_ENOUGH_NEW_CARDS");
  return null;
}

/** Quem está abrindo o pacote. Os nomes e o servidor ficam salvos só para consulta no banco. */
export type PackOwner = {
  id: string;
  /** Nome de usuário do Discord (ex.: "fulano"). */
  userName: string;
  /** Apelido no servidor, ou o nome de exibição global. */
  displayName: string | null;
  guildId: string | null;
  guildName: string | null;
};

export type PackCard = {
  card: CatalogCard;
  /** Quantas cópias a pessoa tem depois de abrir o pacote (1 = carta nova). */
  quantity: number;
};

/**
 * Abre o pacote diário: sorteia 3 cartas, priorizando as que a pessoa ainda não tem.
 * Se sobrarem menos de 3 novas, completa com cartas que ela já tem (somam +1 na quantidade).
 * Tudo é registrado numa única transação no banco (função claim_daily_pack).
 */
export async function openDailyPack(owner: PackOwner): Promise<PackCard[]> {
  assertUserId(owner.id);

  const status = await getPackStatus(owner.id);
  if (!status.available) throw new PackError("PACK_ALREADY_OPENED");

  const cards = activeCards();
  // Só acontece se o catálogo inteiro tiver menos de 3 cartas ativas.
  if (cards.length < cardsPerPack) throw new PackError("NOT_ENOUGH_NEW_CARDS");

  const owned = new Map((await getCollection(owner.id)).map((entry) => [entry.card.id, entry.quantity]));
  const fresh = pickRandom(
    cards.filter((card) => !owned.has(card.id)),
    cardsPerPack,
  );
  const repeated = pickRandom(
    cards.filter((card) => owned.has(card.id)),
    cardsPerPack - fresh.length,
  );
  const picked = [...fresh, ...repeated];

  // A regra de 1 pacote por dia fica no banco. No modo de teste, a marca do dia é apagada antes
  // de cada abertura; no modo normal, nada muda.
  if (testMode) {
    const { error: resetError } = await supabase
      .from("user_daily_pack")
      .update({ last_pack_day: null })
      .eq("user_id", owner.id);
    if (resetError) throw resetError;
  }

  const { error } = await supabase.rpc("claim_daily_pack", {
    p_user_id: owner.id,
    p_timezone: env.PACK_TIME_ZONE,
    p_card_ids: picked.map((card) => card.id),
    p_user_name: owner.userName,
    p_display_name: owner.displayName,
    p_guild_id: owner.guildId,
    p_guild_name: owner.guildName,
  });

  if (error) throw packErrorFrom(error) ?? error;
  return picked
    .sort(compareCards)
    .map((card) => ({ card, quantity: (owned.get(card.id) ?? 0) + 1 }));
}
