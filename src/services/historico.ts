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

let visitsDay = "";
const visits = new Set<string>();

/** Anota que a pessoa abriu a plataforma hoje (uma linha por dia). Nunca atrapalha a página. */
export function logVisit(userId: string) {
  const today = localDate(env.PACK_TIME_ZONE);
  if (today !== visitsDay) {
    visitsDay = today;
    visits.clear();
  }
  if (visits.has(userId)) return;
  visits.add(userId);
  void supabase.rpc("log_visit", { p_user_id: userId, p_timezone: env.PACK_TIME_ZONE }).then(({ error }) => {
    if (error && !isMissing(error)) console.error("Não consegui anotar a visita:", error);
  });
}

export type PackNumbers = {
  visitors: number;
  visitors_without_pack: number;
  first_packs: number;
  could_return_first_week: number;
  returned_first_week: number;
  could_return: number;
  returned: number;
  packs_opened: number;
  packs_available: number;
  chose_target: number;
  redeemed: number;
};

/** Números do conjunto no período (sem período: os últimos 90 dias). ignore: IDs que não contam. null = falta a migração 011. */
export async function getPackNumbers(period: { from: string | null; to: string | null; ignore: string[] }): Promise<PackNumbers | null> {
  const { data, error } = await supabase.rpc("pack_numbers", {
    p_timezone: env.PACK_TIME_ZONE,
    p_from: period.from,
    p_to: period.to,
    p_ignore: period.ignore,
  });
  if (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  return (Array.isArray(data) ? data[0] : data) as PackNumbers;
}
