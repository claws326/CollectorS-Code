import { env } from "../env.js";
import { isMissing } from "./banco.js";
import { supabase } from "./supabase.js";
import { localDate } from "./time.js";

// Histórico de uso (tabela pack_log): só ID, dia e ação, para contagens do conjunto.
// Registra quem abriu a plataforma no dia e os pacotes abertos. Quem grava são as funções do banco. Não aparece em nenhuma tela nem na API.

const oneDay = 24 * 60 * 60 * 1000;

/** Soma nos totais (sem ID) e apaga o que passou de 90 dias. */
async function cleanHistory() {
  const { error } = await supabase.rpc("clean_pack_log", { p_timezone: env.PACK_TIME_ZONE });
  if (error && !isMissing(error)) console.error("Não consegui limpar o histórico antigo:", error);
}

/** Limpa ao iniciar o bot e uma vez por dia. */
export function startHistoryCleanup() {
  void cleanHistory();
  setInterval(() => void cleanHistory(), oneDay).unref();
}

/**
 * Soma nos contadores do dia (tabela daily_counts): só dia, nome e total, sem ID.
 * Nunca espera nem lança: uma falha aqui não pode atrapalhar a ação da pessoa.
 */
export function count(counts: Record<string, number>) {
  void supabase.rpc("count_events", { p_timezone: env.PACK_TIME_ZONE, p_counts: counts }).then(({ error }) => {
    if (error && !isMissing(error)) console.error("Não consegui somar os contadores:", error.message);
  });
}

let visitsDay = "";
const visits = new Set<string>();

/**
 * Anota que a pessoa abriu a plataforma hoje (uma linha por dia). Nunca atrapalha a página.
 * counters: contadores sem ID que valem uma vez por dia (de onde veio, aparelho, idioma).
 */
export function logVisit(userId: string, counters: string[]) {
  const today = localDate(env.PACK_TIME_ZONE);
  if (today !== visitsDay) {
    visitsDay = today;
    visits.clear();
  }
  if (visits.has(userId)) return;
  visits.add(userId);
  for (const name of counters) count({ [name]: 1 });
  void supabase.rpc("log_visit", { p_user_id: userId, p_timezone: env.PACK_TIME_ZONE }).then(({ error }) => {
    if (error && !isMissing(error)) console.error("Não consegui anotar a visita:", error.message);
  });
}

type Count = "visitors" | "visitorsWithPack" | "firstPacks" | "firstPacksVisited" | "firstPackSameDay" | "chose" | "choseSameDay"
  | "week1Of" | "week1" | "week2Of" | "week2" | "week4Of" | "week4" | "visitDays" | "visitDaysNoPack" | "wasAway" | "cameBack"
  | "packsOpened" | "packsReceived" | "players" | "fullStock" | "redeemed" | "fullBars" | "finished" | "backAfterFinish"
  | "changedLook" | "showcase" | "usesTitle" | "arrangedAlbum" | "publicProfile";
type Median = "daysPerWeek" | "daysToRedeem" | "medianCards" | "daysToFinish";

export type Metrics = Record<Count, number> &
  /** Valor da pessoa do meio. null = ainda sem dados. */
  Record<Median, number | null> & {
    activeByWeek: number[];
    favorites: Record<string, number>;
    counters: Record<string, number>;
  };

/** Métricas do conjunto no período (sem período: os últimos 90 dias). ignore: IDs que não contam. null = falta a migração 011. */
export async function getMetrics(options: { from: string | null; to: string | null; ignore: string[]; goal: number; cards: string[] }): Promise<Metrics | null> {
  const { data, error } = await supabase.rpc("app_metrics", {
    p_timezone: env.PACK_TIME_ZONE,
    p_from: options.from,
    p_to: options.to,
    p_ignore: options.ignore,
    p_goal: options.goal,
    p_cards: options.cards,
  });
  if (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  return data as Metrics;
}
