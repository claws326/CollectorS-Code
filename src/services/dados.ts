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
  const { failed } = forgetPerson(userId);
  if (failed.length) {
    console.error(`⚠ Alguém apagou os dados, mas não consegui ler: ${failed.join(", ")}. Corrija o arquivo e rode: npm run teste:esquecer -- ${userId}`);
  }
}
