import { env } from "../env.js";
import { activeCards, catalog, compareCards, getCard, testMode, type CatalogCard } from "./catalog.js";
import { isMissing } from "./banco.js";
import { count } from "./historico.js";
import { maxStoredPacks, packsReady } from "./pacotes.js";
import { pointsCap } from "./progresso.js";
import { drawPack } from "./sorteio.js";
import { supabase } from "./supabase.js";
import { localDate, nextMidnight } from "./time.js";

export const cardsPerPack = 3;

export type PackErrorCode =
  | "PACK_ALREADY_OPENED"
  | "PACK_CHANGED"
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
  /** Nunca abriu um pacote. */
  first: boolean;
  /** Pacotes que a pessoa pode abrir agora (juntam até maxStoredPacks). */
  count: number;
  max: number;
  claimDay: string;
  nextResetAt: string;
  timeZone: string;
};

export async function getPackStatus(userId: string): Promise<PackStatus> {
  assertUserId(userId);
  const claimDay = localDate(env.PACK_TIME_ZONE);

  const read = async (columns: string) => {
    const { data, error } = await supabase.from("user_daily_pack").select(columns).eq("user_id", userId).maybeSingle();
    if (error) throw error;
    return data as unknown as { last_pack_day: string | null; pack_stock?: number; stock_day?: string | null } | null;
  };
  let max = maxStoredPacks;
  const row = await read("last_pack_day, pack_stock, stock_day").catch((error) => {
    // Sem a migração 011 os pacotes não acumulam: vale 1 por dia, como antes.
    if (!isMissing(error)) throw error;
    max = 1;
    return read("last_pack_day");
  });

  const ready = Math.min(max, packsReady(row, claimDay));
  return {
    // No modo de teste (npm run start:teste), dá para abrir pacotes sem esperar.
    available: testMode || ready > 0,
    first: row === null,
    count: ready,
    max,
    claimDay,
    nextResetAt: nextMidnight(env.PACK_TIME_ZONE).toISOString(),
    timeZone: env.PACK_TIME_ZONE,
  };
}

function packErrorFrom(error: { message?: string } | null): PackError | null {
  const message = error?.message ?? "";
  if (message.includes("PACK_ALREADY_OPENED")) return new PackError("PACK_ALREADY_OPENED");
  if (message.includes("PACK_CHANGED")) return new PackError("PACK_CHANGED");
  if (message.includes("NOT_ENOUGH_NEW_CARDS")) return new PackError("NOT_ENOUGH_NEW_CARDS");
  return null;
}

/** Quem está abrindo o pacote. Os nomes ficam salvos para a busca e o perfil. O servidor do Discord não é gravado. */
export type PackOwner = {
  id: string;
  /** Nome de usuário do Discord (ex.: "fulano"). */
  userName: string;
  /** Apelido no servidor, ou o nome de exibição global. */
  displayName: string | null;
};

export type PackCard = {
  card: CatalogCard;
  /** Quantas cópias a pessoa tem depois de abrir o pacote (1 = carta nova). */
  quantity: number;
};

export type OpenedPack = {
  cards: PackCard[];
  /** Pontos ganhos com as repetidas deste pacote. */
  repeated: number;
  /** Todas as cartas da pessoa depois do pacote. */
  owned: Map<string, number>;
};

/**
 * Abre UM pacote: sorteia 3 cartas diferentes pela chance de cada raridade (sorteio.ts).
 * Carta que a pessoa já tem soma +1 na quantidade e +1 ponto na barra.
 * Tudo é registrado numa única transação no banco (função open_pack).
 * from: de onde veio o pedido (só para o contador). expected: quantos pacotes a tela mostrava; num clique duplo, o segundo pedido é recusado.
 */
export async function openPack(owner: PackOwner, from: "comando" | "app", expected: number | null = null): Promise<OpenedPack> {
  try {
    const opened = await openOnePack(owner, expected);
    count({ pacote_tentativa: 1, [`pacote_${from}`]: 1, cartas_novas: opened.cards.length - opened.repeated, cartas_repetidas: opened.repeated });
    return opened;
  } catch (error) {
    // Recusa por falta de pacote não é erro.
    if (!(error instanceof PackError)) count({ pacote_tentativa: 1, pacote_erro: 1 });
    throw error;
  }
}

async function openOnePack(owner: PackOwner, expected: number | null): Promise<OpenedPack> {
  assertUserId(owner.id);

  const status = await getPackStatus(owner.id);
  if (!status.available) throw new PackError("PACK_ALREADY_OPENED");

  const cards = activeCards();
  // Só acontece se o catálogo inteiro tiver menos de 3 cartas ativas.
  if (cards.length < cardsPerPack) throw new PackError("NOT_ENOUGH_NEW_CARDS");

  const owned = new Map((await getCollection(owner.id)).map((entry) => [entry.card.id, entry.quantity]));
  const picked = drawPack({ cards, rarities: catalog.rarities, owned, count: cardsPerPack });
  const repeated = picked.filter((card) => owned.has(card.id)).length;
  for (const card of picked) owned.set(card.id, (owned.get(card.id) ?? 0) + 1);

  const { data, error } = await supabase.rpc("open_pack", {
    p_user_id: owner.id,
    p_timezone: env.PACK_TIME_ZONE,
    p_card_ids: picked.map((card) => card.id),
    p_user_name: owner.userName,
    p_display_name: owner.displayName,
    p_guild_id: null,
    p_expected: testMode ? null : expected,
    p_points_cap: pointsCap(owned),
    p_free: testMode,
  });
  if (error && isMissing(error)) await openPackBeforeMigration(owner, picked);
  else if (error) throw packErrorFrom(error) ?? error;

  // Quem conta as repetidas (e soma os pontos) é o banco, dentro da trava.
  const counted = (data as { repeated: number }[] | null)?.[0]?.repeated;
  return {
    cards: picked.sort(compareCards).map((card) => ({ card, quantity: owned.get(card.id)! })),
    repeated: counted ?? repeated,
    owned,
  };
}

/** Sem a migração 011: usa a função antiga (1 pacote por dia, sem pontos). */
async function openPackBeforeMigration(owner: PackOwner, picked: CatalogCard[]) {
  // A regra de 1 pacote por dia fica no banco. No modo de teste, a marca do dia é apagada antes.
  if (testMode) {
    const { error } = await supabase.from("user_daily_pack").update({ last_pack_day: null }).eq("user_id", owner.id);
    if (error) throw error;
  }
  const { error } = await supabase.rpc("claim_daily_pack", {
    p_user_id: owner.id,
    p_timezone: env.PACK_TIME_ZONE,
    p_card_ids: picked.map((card) => card.id),
    p_user_name: owner.userName,
    p_display_name: owner.displayName,
    p_guild_id: null,
    p_guild_name: null,
  });
  if (error) throw packErrorFrom(error) ?? error;
}
