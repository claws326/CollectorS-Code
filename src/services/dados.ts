import { isMissing, NotReadyError } from "./banco.js";
import { count } from "./historico.js";
import { supabase } from "./supabase.js";
import { forgetPerson } from "./teste-fechado.js";

const discordIdPattern = /^\d{1,20}$/;

/**
 * Apaga tudo o que a plataforma guarda de uma pessoa: cartas, pacotes, pontos, favoritos,
 * álbuns, perfil, prêmios e histórico. Uma operação só no banco, sem volta.
 */
export async function deleteUserData(userId: string) {
  if (!discordIdPattern.test(userId)) throw new Error("INVALID_DISCORD_USER_ID");
  const { error } = await supabase.rpc("delete_user_data", { p_user_id: userId });
  if (error) throw isMissing(error) ? new NotReadyError() : error;
  count({ dados_apagados: 1 });
  // A pessoa sai também da lista de participantes e das cópias do teste fechado, se estiverem aqui.
  try {
    forgetPerson(userId);
  } catch (cause) {
    console.error("Dados apagados do banco, mas não dos arquivos do teste. Rode: npm run teste:esquecer -- <ID>", cause);
  }
}
