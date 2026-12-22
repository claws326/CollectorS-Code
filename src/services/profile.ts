import { parseBackground } from "./backgrounds.js";
import { isMissing, NotReadyError } from "./banco.js";
import { getCard } from "./catalog.js";
import { ownsCard } from "./collection.js";
import { getRewards } from "./premios.js";
import { supabase } from "./supabase.js";

const discordIdPattern = /^\d{1,20}$/;

export type ProfileSettings = {
  /** Fundo do banner: "#rrggbb", "preset:<id>" ou null (padrão). */
  banner: string | null;
  /** Foto: "#rrggbb", "preset:<id>" ou null (foto do Discord). */
  avatar: string | null;
  /** Mostruário (Display → Cards): uma carta e o fundo dela. */
  showcase: { cardId: string | null; background: string | null };
  /** Perfil aberto: outras pessoas podem ver e achar na busca. Começa fechado. */
  isPublic: boolean;
  /** Título escolhido entre os prêmios ganhos ("album:<id>"), ou null. */
  title: string | null;
};

export class ProfileError extends Error {
  constructor(readonly code: "INVALID_INPUT" | "CARD_NOT_OWNED" | "REWARD_NOT_EARNED" | "NOT_FOUND") {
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
};

const empty: ProfileSettings = { banner: null, avatar: null, showcase: { cardId: null, background: null }, isPublic: false, title: null };

export async function getProfileSettings(userId: string): Promise<ProfileSettings> {
  assertUserId(userId);
  const read = async (columns: string) => {
    const { data, error } = await supabase.from("user_profiles").select(columns).eq("user_id", userId).maybeSingle();
    if (error) throw error;
    return data as unknown as ProfileRow | null;
  };
  const basic = "banner, avatar, showcase_card_id, showcase_background";
  // Sem a migração 011, todo perfil conta como fechado.
  const data = await read(`${basic}, is_public, title_id`).catch((error) => {
    if (isMissing(error)) return read(basic);
    throw error;
  });
  if (!data) return structuredClone(empty);

  // Carta que saiu do catálogo some do mostruário.
  const cardId = data.showcase_card_id && getCard(data.showcase_card_id) ? data.showcase_card_id : null;
  return {
    banner: data.banner,
    avatar: data.avatar,
    showcase: { cardId, background: data.showcase_background },
    isPublic: data.is_public ?? false,
    title: data.title_id ?? null,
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
  showcase: Partial<{ cardId: unknown; background: unknown }>;
  isPublic: unknown;
  title: unknown;
}>;

/** Atualiza só os campos enviados. Valida fundos e se a carta do mostruário é da pessoa. */
export async function updateProfile(userId: string, update: ProfileUpdate): Promise<ProfileSettings> {
  assertUserId(userId);
  const row: Record<string, string | boolean | null> = {};

  try {
    if ("banner" in update) row.banner = parseBackground(update.banner);
    if ("avatar" in update) row.avatar = parseBackground(update.avatar);
    if (update.showcase && "background" in update.showcase) {
      row.showcase_background = parseBackground(update.showcase.background);
    }
  } catch {
    throw new ProfileError("INVALID_INPUT");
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

  if (update.showcase && "cardId" in update.showcase) {
    const cardId = update.showcase.cardId;
    if (cardId === null || cardId === "") {
      row.showcase_card_id = null;
    } else {
      if (typeof cardId !== "string" || !getCard(cardId)) throw new ProfileError("INVALID_INPUT");
      if (!(await ownsCard(userId, cardId))) throw new ProfileError("CARD_NOT_OWNED");
      row.showcase_card_id = cardId;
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
  const term = query.trim().slice(0, 32);
  if (term.length < 2) return [];
  const { data, error } = await supabase.rpc("search_players", { p_term: term });
  if (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  return ((data ?? []) as { user_id: string; user_name: string | null; display_name: string | null }[]).map((row) => ({
    id: row.user_id,
    name: row.display_name ?? row.user_name ?? "Jogador",
    username: row.user_name,
  }));
}
