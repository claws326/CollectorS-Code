import { isMissing } from "./banco.js";
import { catalog, collaboratorMode, testMode, type Album } from "./catalog.js";
import { supabase } from "./supabase.js";

// Prêmios por completar uma coleção: um título para o perfil e, se o álbum tiver "weather", um clima
// no mostruário. O que a pessoa ganha fica gravado (user_rewards): não se perde se entrarem cartas novas.

export const rewardOf = (album: Album) => `album:${album.id}`;

/** Título do prêmio do álbum. Sem "reward-title" no catálogo, usa o nome da coleção. */
export function rewardTitle(album: Album) {
  return {
    name: album["reward-title"] ?? `Coleção ${album.title}`,
    nameEn: album["reward-title-en"] ?? `${album["title-en"] ?? album.title} collection`,
  };
}

/**
 * A coleção só está completa com TODAS as vagas preenchidas: enquanto houver "Em breve", o prêmio espera.
 * No modo de teste bastam as cartas que já existem, para dar para ver o prêmio.
 */
export function isComplete(album: Album, owned: { has(id: string): boolean }) {
  if (!album.cardIds.length || (!testMode && !collaboratorMode && album.cardIds.length < album.size)) return false;
  return album.cardIds.every((id) => owned.has(id));
}

/** Prêmios já ganhos. Sem a migração 011, ninguém tem prêmio ainda. */
export async function getRewards(userId: string): Promise<Set<string>> {
  const { data, error } = await supabase.from("user_rewards").select("reward_id").eq("user_id", userId);
  if (error) {
    if (isMissing(error)) return new Set();
    throw error;
  }
  return new Set((data ?? []).map((row) => row.reward_id as string));
}

/** Confere as coleções no servidor e grava os prêmios que faltavam. Devolve todos e os novos. */
export async function syncRewards(userId: string, owned: { has(id: string): boolean }) {
  const earned = await getRewards(userId);
  const fresh: Album[] = [];
  for (const album of catalog.albums) {
    if (earned.has(rewardOf(album)) || !isComplete(album, owned)) continue;
    const { error } = await supabase
      .from("user_rewards")
      .upsert({ user_id: userId, reward_id: rewardOf(album) }, { onConflict: "user_id,reward_id", ignoreDuplicates: true });
    if (error) {
      if (isMissing(error)) break;
      throw error;
    }
    earned.add(rewardOf(album));
    fresh.push(album);
  }
  return { earned, fresh };
}
