import { isMissing, NotReadyError } from "./banco.js";
import { catalog } from "./catalog.js";
import { supabase } from "./supabase.js";

// O que a pessoa já viu uma vez e não precisa ver de novo (tabela user_seen):
//   "convite"         o convite para escolher uma carta, depois do primeiro pacote
//   "dica-mostrar"    a dica de mostrar o perfil no canal, depois de personalizar
//   "cena:<álbum>"    a cena de coleção completa
// Fica na conta, e não no aparelho: quem viu no celular não vê de novo no computador.

const isSeenItem = (item: unknown): item is string =>
  item === "convite" ||
  item === "dica-mostrar" || (typeof item === "string" && catalog.albums.some((album) => item === `cena:${album.id}`));

/** null = falta a migração 011 (a página não mostra convite nem cena). */
export async function getSeen(userId: string): Promise<string[] | null> {
  const { data, error } = await supabase.from("user_seen").select("item").eq("user_id", userId);
  if (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  return (data ?? []).map((row) => row.item as string);
}

/** false = item que não existe. */
export async function markSeen(userId: string, item: unknown) {
  if (!isSeenItem(item)) return false;
  const { error } = await supabase
    .from("user_seen")
    .upsert({ user_id: userId, item }, { onConflict: "user_id,item", ignoreDuplicates: true });
  if (error) throw isMissing(error) ? new NotReadyError() : error;
  return true;
}
