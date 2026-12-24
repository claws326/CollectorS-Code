import { parseBackground } from "./backgrounds.js";
import { isMissing, NotReadyError } from "./banco.js";
import { getCard, isObtainable } from "./catalog.js";
import { getCollection, ownsCard } from "./collection.js";
import { canUseItem } from "./itens.js";
import { canUsePiece, defaultLook, findPiece, kindOfKey, lookKeys, readChoice, type Look } from "./pecas.js";
import { parseBio, readStored, searchTerm, toStored } from "./perfil-dados.js";
import { getRewards } from "./premios.js";
import { supabase } from "./supabase.js";

const discordIdPattern = /^\d{1,20}$/;

export type ProfileSettings = {
  /** Fundo do banner: "#rrggbb", "preset:<id>" ou null (padrão). */
  banner: string | null;
  /** Foto: "#rrggbb", "preset:<id>" ou null (foto do Discord). */
  avatar: string | null;
  /** Mostruário: a carta do meio, as dos lados e o fundo. */
  showcase: { cardId: string | null; leftId: string | null; rightId: string | null; background: string | null };
  /** Perfil aberto: outras pessoas podem ver e achar na busca. Começa fechado. */
  isPublic: boolean;
  /** Título escolhido entre os prêmios ganhos ("album:<id>"), ou null. */
  title: string | null;
  /** Peças escolhidas: forma, cor de destaque, moldura, estampas (banner e Display) e disposição. */
  look: Look;
  /** Fundo atrás da página inteira do perfil: "#rrggbb", "preset:<id>" ou null (padrão). */
  pageBackground: string | null;
  /** Descrição do perfil, até 100 caracteres, uma linha. null = sem descrição. */
  bio: string | null;
};

/** Lugares do mostruário e a coluna de cada um. */
const showcaseSlots = { cardId: "showcase_card_id", leftId: "showcase_left_id", rightId: "showcase_right_id" } as const;
type ShowcaseSlot = keyof typeof showcaseSlots;

export class ProfileError extends Error {
  constructor(readonly code: "INVALID_INPUT" | "CARD_NOT_OWNED" | "REWARD_NOT_EARNED" | "NOT_FOUND" | "INVALID_BIO") {
    super(code);
    this.name = "ProfileError";
  }
}

function assertUserId(userId: string) {
  if (!discordIdPattern.test(userId)) throw new ProfileError("INVALID_INPUT");
}

type ProfileRow = {
  banner: string | null;
  avatar: string | null;
  showcase_card_id: string | null;
  showcase_background: string | null;
  is_public?: boolean;
  title_id?: string | null;
  showcase_left_id?: string | null;
  showcase_right_id?: string | null;
  look?: unknown;
};

const empty: ProfileSettings = { banner: null, avatar: null, showcase: { cardId: null, leftId: null, rightId: null, background: null }, isPublic: false, title: null, look: defaultLook, pageBackground: null, bio: null };

export async function getProfileSettings(userId: string): Promise<ProfileSettings> {
  assertUserId(userId);
  const read = async (columns: string) => {
    const { data, error } = await supabase.from("user_profiles").select(columns).eq("user_id", userId).maybeSingle();
    if (error) throw error;
    return data as unknown as ProfileRow | null;
  };
  const basic = "banner, avatar, showcase_card_id, showcase_background";
  // Sem a migração 011, todo perfil conta como fechado.
  const data = await read(`${basic}, is_public, title_id, showcase_left_id, showcase_right_id, look`).catch((error) => {
    if (isMissing(error)) return read(basic);
    throw error;
  });
  if (!data) return structuredClone(empty);

  // Carta que saiu do catálogo some do mostruário.
  const shown = (id: string | null | undefined) => (id && getCard(id) ? id : null);
  return {
    banner: data.banner,
    avatar: data.avatar,
    showcase: {
      cardId: shown(data.showcase_card_id),
      leftId: shown(data.showcase_left_id),
      rightId: shown(data.showcase_right_id),
      background: data.showcase_background,
    },
    isPublic: data.is_public ?? false,
    title: data.title_id ?? null,
    ...readStored(data.look),
  };
}

/** Nome guardado no banco (de quando a pessoa abriu pacotes). null = nunca jogou. */
export async function getStoredName(userId: string) {
  assertUserId(userId);
  const { data, error } = await supabase
    .from("user_daily_pack")
    .select("user_name, display_name")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data as { user_name: string | null; display_name: string | null } | null;
}

type ProfileUpdate = Partial<{
  banner: unknown;
  avatar: unknown;
  showcase: Partial<Record<ShowcaseSlot | "background", unknown>>;
  isPublic: unknown;
  title: unknown;
  look: unknown;
  pageBackground: unknown;
  bio: unknown;
}>;

/** Confere cada peça enviada e junta com as que já estavam salvas. */
async function checkLook(userId: string, look: Look, raw: unknown): Promise<Look> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ProfileError("INVALID_INPUT");
  const [collection, rewards] = await Promise.all([getCollection(userId), getRewards(userId)]);
  const has = { cards: collection.map((entry) => entry.card).filter(isObtainable).length, rewards };
  const next = { ...look };
  for (const key of lookKeys) {
    if (!(key in raw)) continue;
    const value = readChoice(key, (raw as Record<string, unknown>)[key]);
    if (value === undefined) throw new ProfileError("INVALID_INPUT");
    // A cor livre de destaque não é peça: é de todos.
    const piece = value === null ? undefined : findPiece(kindOfKey(key), value);
    if (piece && !canUsePiece(piece, has)) throw new ProfileError("REWARD_NOT_EARNED");
    next[key] = value;
  }
  return next;
}

/** Atualiza só os campos enviados. Valida fundos e se a carta do mostruário é da pessoa. */
export async function updateProfile(userId: string, update: ProfileUpdate): Promise<ProfileSettings> {
  assertUserId(userId);
  const row: Record<string, string | boolean | object | null> = {};
  let pageBackground: string | null | undefined;

  try {
    if ("banner" in update) row.banner = parseBackground(update.banner);
    if ("avatar" in update) row.avatar = parseBackground(update.avatar);
    if (update.showcase && "background" in update.showcase) {
      row.showcase_background = parseBackground(update.showcase.background);
    }
    if ("pageBackground" in update) pageBackground = parseBackground(update.pageBackground);
  } catch {
    throw new ProfileError("INVALID_INPUT");
  }
  // Peças, fundo da página e descrição ficam juntos na coluna look: grava os três de uma vez.
  if ("look" in update || pageBackground !== undefined || "bio" in update) {
    const current = await getProfileSettings(userId);
    let bio = current.bio;
    if ("bio" in update) {
      try {
        bio = parseBio(update.bio);
      } catch {
        throw new ProfileError("INVALID_BIO");
      }
    }
    row.look = toStored({
      look: "look" in update ? await checkLook(userId, current.look, update.look) : current.look,
      pageBackground: pageBackground !== undefined ? pageBackground : current.pageBackground,
      bio,
    });
  }
  // Fundo que é prêmio: só de quem ganhou.
  for (const value of [row.banner, row.avatar, row.showcase_background, pageBackground]) {
    if (typeof value === "string" && !(await canUseItem(userId, value))) throw new ProfileError("REWARD_NOT_EARNED");
  }

  if ("isPublic" in update) {
    if (typeof update.isPublic !== "boolean") throw new ProfileError("INVALID_INPUT");
    row.is_public = update.isPublic;
  }

  if ("title" in update) {
    if (update.title === null) row.title_id = null;
    else if (typeof update.title !== "string") throw new ProfileError("INVALID_INPUT");
    else if (!(await getRewards(userId)).has(update.title)) throw new ProfileError("REWARD_NOT_EARNED");
    else row.title_id = update.title;
  }

  const slots = (Object.keys(showcaseSlots) as ShowcaseSlot[]).filter((key) => update.showcase && key in update.showcase);
  if (slots.length) {
    const { showcase } = await getProfileSettings(userId);
    const next = Object.fromEntries(slots.map((slot) => [slot, update.showcase![slot] || null])) as Record<string, string | null>;
    const chosen = Object.values(next).filter((id) => id !== null);
    if (new Set(chosen).size !== chosen.length) throw new ProfileError("INVALID_INPUT");
    for (const id of chosen) {
      if (typeof id !== "string") throw new ProfileError("INVALID_INPUT");
      // Carta que não existe e carta que a pessoa não tem dão a mesma resposta: assim ninguém descobre cartas escondidas.
      if (!getCard(id) || !(await ownsCard(userId, id))) throw new ProfileError("CARD_NOT_OWNED");
    }
    for (const slot of slots) {
      row[showcaseSlots[slot]] = next[slot]!;
      // Carta que já estava em outro lugar troca de lugar com a que sai.
      const other = (Object.keys(showcaseSlots) as ShowcaseSlot[]).find((key) => !slots.includes(key) && showcase[key] && showcase[key] === next[slot]);
      if (other) row[showcaseSlots[other]] = showcase[slot];
    }
  }

  if (Object.keys(row).length) {
    const { error } = await supabase
      .from("user_profiles")
      .upsert({ user_id: userId, ...row, updated_at: new Date().toISOString() });
    if (error) throw isMissing(error) ? new NotReadyError() : error;
  }
  return getProfileSettings(userId);
}

/** Outra pessoa pode ver este perfil? O próprio dono sempre pode. */
export async function canSeeProfile(userId: string, viewerId: string) {
  return userId === viewerId || (await getProfileSettings(userId)).isPublic;
}

/** Procura pessoas pelo nome de usuário ou apelido. Só aparece quem abriu o perfil. */
export async function searchPlayers(query: string) {
  const term = searchTerm(query);
  if (term.length < 2) return [];
  const { data, error } = await supabase.rpc("search_players", { p_term: term });
  if (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  return ((data ?? []) as PlayerRow[]).map(toPlayer);
}

type PlayerRow = { user_id: string; user_name: string | null; display_name: string | null };
const toPlayer = (row: PlayerRow) => ({ id: row.user_id, name: row.display_name ?? row.user_name ?? "Jogador", username: row.user_name });

/** De quantos em quantos nomes a lista de perfis abertos vem. */
export const playerPage = 20;

/**
 * Lista de quem abriu o perfil, em ordem alfabética, de playerPage em playerPage (012_lista_de_perfis.sql).
 * Quem tem o perfil fechado nunca aparece. Sem a 012 no banco, a lista vem vazia.
 */
export async function listPlayers(offset: number) {
  const start = Number.isInteger(offset) && offset >= 0 && offset <= 100_000 ? offset : 0;
  // Pede um a mais só para saber se ainda tem nomes depois.
  const { data, error } = await supabase.rpc("list_players", { p_offset: start, p_limit: playerPage + 1 });
  if (error) {
    if (isMissing(error)) return { players: [], more: false };
    throw error;
  }
  const rows = (data ?? []) as PlayerRow[];
  return { players: rows.slice(0, playerPage).map(toPlayer), more: rows.length > playerPage };
}
