import { randomInt } from "node:crypto";
import { env } from "../env.js";
import { isMissing, NotReadyError } from "./banco.js";
import { catalog, getCard, isObtainable, type CatalogCard } from "./catalog.js";
import { cardsPerPack, getCollection } from "./collection.js";
import { count } from "./historico.js";
import { syncRewards } from "./premios.js";
import { supabase } from "./supabase.js";

// Trocas entre pessoas: uma repetida por outra da MESMA raridade, com um código passado por fora do app.
// Ligadas com "trades": { "enabled": true } no cards.json, e cada pessoa liga a sua.
// Confirmação em dois passos: as duas pessoas confirmam (cada lado fica verde) e, com os dois confirmados,
// a troca acontece depois de 5 segundos, nos quais qualquer um ainda pode desfazer.
// Quem confere e grava é o banco (offer_trade, propose_trade, set_trade_ok, finish_trade: migração 013).
// Aqui ficam as regras do catálogo: raridade, carta especial e carta fora do jogo.

/** O código vale por este tempo. */
const codeHours = 24;
/** Espera entre os dois confirmarem e a troca acontecer. */
export const finishSeconds = 5;
// Sem 0, O, 1 e I, que se confundem. 32 letras e números: 60 bits, não dá para adivinhar.
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const tradesEnabled = () => catalog.trades.enabled;

export type TradeErrorCode =
  | "DISABLED"
  | "OFF"
  | "NEW_ACCOUNT"
  | "LIMIT"
  | "ALREADY_OPEN"
  | "ALREADY_PROPOSED"
  | "NO_SPARE"
  | "BAD_CODE"
  | "OWN_CODE"
  | "OTHER_CANNOT"
  | "SAME_CARD"
  | "RARITY"
  | "CHANGED"
  | "CANCELLED";

const databaseErrors: TradeErrorCode[] = [
  "OFF", "NEW_ACCOUNT", "LIMIT", "ALREADY_OPEN", "ALREADY_PROPOSED", "NO_SPARE", "BAD_CODE", "OWN_CODE",
  "OTHER_CANNOT", "SAME_CARD", "CHANGED", "CANCELLED",
];

export class TradeError extends Error {
  constructor(readonly code: TradeErrorCode) {
    super(code);
    this.name = "TradeError";
  }
}

type TradeRow = {
  id: number;
  code: string | null;
  status: "aberta" | "proposta" | "recusada" | "feita" | "cancelada";
  from_id: string | null;
  from_card: string;
  to_id: string | null;
  to_card: string | null;
  proposal: number;
  expires_at: string | null;
  to_seen: boolean;
  from_ok: boolean;
  to_ok: boolean;
  ready_at: string | null;
  from_seen: boolean;
};

const rules = () => ({
  perDay: catalog.trades["per-day"],
  minCards: catalog.trades["min-packs"] * cardsPerPack,
  minDays: catalog.trades["min-days"],
});

async function call<T>(name: string, parameters: Record<string, unknown>): Promise<T> {
  if (!tradesEnabled()) throw new TradeError("DISABLED");
  const { data, error } = await supabase.rpc(name, parameters);
  if (!error) return data as T;
  if (isMissing(error)) throw new NotReadyError();
  const code = databaseErrors.find((entry) => error.message === entry);
  throw code ? new TradeError(code) : error;
}

/** Carta que pode ser trocada: do jogo, e nunca uma especial. */
function tradable(id: unknown): CatalogCard {
  const card = typeof id === "string" ? getCard(id) : undefined;
  if (!isObtainable(card)) throw new TradeError("NO_SPARE");
  return card;
}

/** Só se troca carta da mesma raridade. */
export const sameRarity = (a: { rarityRank: number }, b: { rarityRank: number }) => a.rarityRank === b.rarityRank;

/** Aceita o código com minúsculas, espaços e traços. null = não tem como ser um código. */
export function parseCode(raw: unknown) {
  const code = typeof raw === "string" ? raw.slice(0, 40).toUpperCase().replace(/[\s-]/g, "") : "";
  return code.length === 12 && [...code].every((letter) => alphabet.includes(letter)) ? code : null;
}

const newCode = () => Array.from({ length: 12 }, () => alphabet[randomInt(alphabet.length)]).join("");

async function setting(userId: string) {
  const { data, error } = await supabase.from("user_profiles").select("trades_on").eq("user_id", userId).maybeSingle();
  if (error) throw isMissing(error) ? new NotReadyError() : error;
  return Boolean(data?.trades_on);
}

export async function setTradesOn(userId: string, on: unknown) {
  if (typeof on !== "boolean") throw new TradeError("OFF");
  await call("set_trades_on", { p_user_id: userId, p_on: on, p_timezone: env.PACK_TIME_ZONE });
}

/** Tudo o que a tela de trocas da pessoa mostra. IDs dos outros não saem do servidor: quem chama troca pelo nome. */
export async function getTrades(userId: string) {
  if (!(await setting(userId))) return { on: false as const };
  const barrier = await call<"OFF" | "NEW_ACCOUNT" | "LIMIT" | null>("trade_barrier", {
    p_user_id: userId,
    p_timezone: env.PACK_TIME_ZONE,
    p_rules: rules(),
  });
  const read = async (column: "from_id" | "to_id") => {
    const { data, error } = await supabase.from("trades").select(columns).eq(column, userId).order("id", { ascending: false }).limit(20);
    if (error) throw error;
    return data as unknown as TradeRow[];
  };
  let [mine, received] = await Promise.all([read("from_id"), read("to_id")]);
  // A espera de 5 segundos já passou e o servidor ainda não concluiu (por exemplo, ele reiniciou): conclui agora.
  const due = [...mine, ...received].filter((row) => row.status === "proposta" && row.ready_at && Date.parse(row.ready_at) <= Date.now());
  if (due.length) {
    await Promise.all(due.map((row) => finishTrade(row.id).catch((cause) => console.error("Não consegui concluir a troca:", cause))));
    [mine, received] = await Promise.all([read("from_id"), read("to_id")]);
  }
  const alive = (row: TradeRow) => row.status !== "feita" && row.status !== "cancelada" && Date.parse(row.expires_at!) > Date.now();
  return {
    on: true as const,
    barrier,
    /** Oferta aberta da pessoa. */
    offer: mine.find(alive) ?? null,
    /** Proposta que ela enviou (ou que foi recusada e ela pode refazer). */
    proposal: received.find(alive) ?? null,
    /** Resultados que ela ainda não viu: dos dois lados (carta que chegou) e propostas canceladas. */
    results: [
      ...received.filter((row) => (row.status === "feita" || row.status === "cancelada") && !row.to_seen).map((row) => ({ row, side: "to" as const })),
      ...mine.filter((row) => row.status === "feita" && !row.from_seen).map((row) => ({ row, side: "from" as const })),
    ],
  };
}

const columns = "id, code, status, from_id, from_card, to_id, to_card, proposal, expires_at, to_seen, from_ok, to_ok, ready_at, from_seen";

/** Aviso da tela principal: uma proposta espera "resposta", ou a proposta da pessoa teve "resultado". null = trocas desligadas. */
export async function tradeNotice(userId: string) {
  if (!tradesEnabled()) return null;
  if (!(await setting(userId))) return { on: false, notice: null };
  const { data, error } = await supabase
    .from("trades")
    .select("from_id, status, expires_at, to_seen, from_seen, from_ok, to_ok")
    .or(`from_id.eq.${userId},to_id.eq.${userId}`)
    .order("id", { ascending: false })
    .limit(40);
  if (error) throw error;
  const rows = data as unknown as Pick<TradeRow, "from_id" | "status" | "expires_at" | "to_seen" | "from_seen" | "from_ok" | "to_ok">[];
  const alive = (row: (typeof rows)[number]) => row.expires_at !== null && Date.parse(row.expires_at) > Date.now();
  // Uma proposta espera a confirmação desta pessoa.
  const mineToConfirm = (row: (typeof rows)[number]) => (row.from_id === userId ? !row.from_ok : !row.to_ok);
  if (rows.some((row) => row.status === "proposta" && alive(row) && mineToConfirm(row))) return { on: true, notice: "resposta" as const };
  const answered = rows.some((row) =>
    row.from_id === userId
      ? row.status === "feita" && !row.from_seen
      : (row.status === "recusada" && alive(row)) || ((row.status === "feita" || row.status === "cancelada") && !row.to_seen),
  );
  return { on: true, notice: answered ? ("resultado" as const) : null };
}

export async function offerTrade(userId: string, cardId: unknown) {
  await call("offer_trade", {
    p_user_id: userId,
    p_card_id: tradable(cardId).id,
    p_code: newCode(),
    p_hours: codeHours,
    p_timezone: env.PACK_TIME_ZONE,
    p_rules: rules(),
  });
  count({ troca_oferta: 1 });
}

/**
 * Repetidas desta pessoa que servem para a troca: da mesma raridade e diferentes da carta oferecida.
 * Quem recebe pode já ter a carta (ganha mais uma cópia).
 */
async function choicesFor(userId: string, trade: TradeRow) {
  const offered = tradable(trade.from_card);
  const mine = await getCollection(userId);
  return {
    offered,
    choices: mine.filter((entry) => entry.quantity >= 2 && isObtainable(entry.card) && sameRarity(entry.card, offered) && entry.card.id !== offered.id),
  };
}

/** Oferta de um código, com as repetidas que servem. */
export async function findOffer(userId: string, rawCode: unknown) {
  const code = parseCode(rawCode);
  if (!(await setting(userId))) throw new TradeError("OFF");
  if (!code) throw new TradeError("BAD_CODE");
  const [trade] = await call<TradeRow[]>("find_trade", { p_user_id: userId, p_code: code });
  const { offered, choices } = await choicesFor(userId, trade!);
  return { fromId: trade!.from_id!, offered, choices };
}

export async function proposeTrade(userId: string, rawCode: unknown, cardId: unknown) {
  const code = parseCode(rawCode);
  if (!code) throw new TradeError("BAD_CODE");
  const card = tradable(cardId);
  const [trade] = await call<TradeRow[]>("find_trade", { p_user_id: userId, p_code: code });
  if (!sameRarity(card, tradable(trade!.from_card))) throw new TradeError("RARITY");
  await call("propose_trade", { p_user_id: userId, p_code: code, p_card_id: card.id, p_timezone: env.PACK_TIME_ZONE, p_rules: rules() });
  count({ troca_proposta: 1 });
}

/**
 * Uma das pessoas confirma a proposta que estava na tela (ok = true; o lado dela fica verde) ou desfaz a
 * confirmação (ok = false). Com os dois confirmados, a troca acontece em finishSeconds. Devolve quantos
 * milissegundos faltam (null = ainda falta alguém confirmar).
 */
export async function setTradeOk(userId: string, tradeId: unknown, proposal: unknown, ok: unknown) {
  if (!Number.isSafeInteger(tradeId) || !Number.isSafeInteger(proposal) || typeof ok !== "boolean") throw new TradeError("CANCELLED");
  if (!tradesEnabled()) throw new TradeError("DISABLED");
  if (ok) {
    const { data, error } = await supabase.from("trades").select("from_card, to_card").eq("id", tradeId).maybeSingle();
    if (error) throw isMissing(error) ? new NotReadyError() : error;
    const trade = data as Pick<TradeRow, "from_card" | "to_card"> | null;
    if (!trade?.to_card) throw new TradeError("CANCELLED");
    if (!sameRarity(tradable(trade.from_card), tradable(trade.to_card))) throw new TradeError("RARITY");
  }
  const left = await call<number | null>("set_trade_ok", { p_user_id: userId, p_trade_id: tradeId, p_proposal: proposal, p_ok: ok, p_seconds: finishSeconds });
  if (left !== null) scheduleFinish(tradeId as number, left);
  return left;
}

/** Trocas esperando os 5 segundos neste servidor. Se ele reiniciar, a próxima leitura da tela conclui (getTrades). */
const waiting = new Map<number, NodeJS.Timeout>();

function scheduleFinish(tradeId: number, milliseconds: number) {
  clearTimeout(waiting.get(tradeId));
  const timer = setTimeout(() => {
    waiting.delete(tradeId);
    finishTrade(tradeId).catch((cause) => console.error("Não consegui concluir a troca:", cause));
  }, milliseconds + 150);
  timer.unref();
  waiting.set(tradeId, timer);
}

/**
 * Conclui a troca se os dois confirmaram e a espera acabou. Só a primeira chamada troca as cartas.
 * Se algo mudou (uma das cartas não está mais disponível), as confirmações voltam e nada muda.
 */
export async function finishTrade(tradeId: number) {
  const { data, error } = await supabase.from("trades").select("from_id, from_card, to_id, to_card, status").eq("id", tradeId).maybeSingle();
  if (error) throw isMissing(error) ? new NotReadyError() : error;
  const trade = data as Pick<TradeRow, "from_id" | "from_card" | "to_id" | "to_card" | "status"> | null;
  if (!trade || trade.status !== "proposta" || !trade.to_card) return;
  const give = getCard(trade.from_card);
  const get = getCard(trade.to_card);
  // Regra do catálogo que o banco não conhece: carta do jogo, não especial, mesma raridade.
  if (!isObtainable(give) || !isObtainable(get) || !sameRarity(give, get)) {
    const { error: resetError } = await supabase.from("trades").update({ from_ok: false, to_ok: false, ready_at: null }).eq("id", tradeId);
    if (resetError) throw resetError;
    return;
  }
  const result = await call<string>("finish_trade", { p_trade_id: tradeId, p_timezone: env.PACK_TIME_ZONE, p_rules: rules() });
  if (result !== "DONE") return;
  count({ troca_feita: 1 });
  // A troca pode ter completado a coleção de alguém. Se falhar, a conferência se repete no próximo pacote.
  for (const person of [trade.from_id, trade.to_id]) {
    if (person) await rewardAfterTrade(person).catch((cause) => console.error("Troca gravada, mas não conferi o prêmio:", cause));
  }
}

async function rewardAfterTrade(userId: string) {
  await syncRewards(userId, new Set((await getCollection(userId)).map((entry) => entry.card.id)));
}

export async function closeTrade(userId: string, tradeId: unknown, action: unknown) {
  if (!Number.isSafeInteger(tradeId) || (action !== "cancelar" && action !== "recusar" && action !== "desistir")) throw new TradeError("CANCELLED");
  await call("close_trade", { p_user_id: userId, p_trade_id: tradeId, p_action: action, p_timezone: env.PACK_TIME_ZONE });
}

export async function markTradesSeen(userId: string) {
  await call("trade_seen", { p_user_id: userId });
}
