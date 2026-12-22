import { parseBackground } from "./backgrounds.js";
import { getCard } from "./catalog.js";
import { ownsCard } from "./collection.js";
import { supabase } from "./supabase.js";

const discordIdPattern = /^\d{1,20}$/;

export type ProfileSettings = {
  /** Fundo do banner: "#rrggbb", "preset:<id>" ou null (padrão). */
  banner: string | null;
  /** Foto: "#rrggbb", "preset:<id>" ou null (foto do Discord). */
  avatar: string | null;
  /** Mostruário (Display → Cards): uma carta e o fundo dela. */
  showcase: { cardId: string | null; background: string | null };
};

export class ProfileError extends Error {
  constructor(readonly code: "INVALID_INPUT" | "CARD_NOT_OWNED" | "NOT_FOUND") {
    super(code);
    this.name = "ProfileError";
  }
}

function assertUserId(userId: string) {
  if (!discordIdPattern.test(userId)) throw new ProfileError("INVALID_INPUT");
}

const empty: ProfileSettings = { banner: null, avatar: null, showcase: { cardId: null, background: null } };

export async function getProfileSettings(userId: string): Promise<ProfileSettings> {
  assertUserId(userId);
  const { data, error } = await supabase
    .from("user_profiles")
    .select("banner, avatar, showcase_card_id, showcase_background")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return structuredClone(empty);

  // Carta que saiu do catálogo some do mostruário.
  const cardId = data.showcase_card_id && getCard(data.showcase_card_id) ? (data.showcase_card_id as string) : null;
  return {
    banner: data.banner,
    avatar: data.avatar,
    showcase: { cardId, background: data.showcase_background },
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
}>;

/** Atualiza só os campos enviados. Valida fundos e se a carta do mostruário é da pessoa. */
export async function updateProfile(userId: string, update: ProfileUpdate): Promise<ProfileSettings> {
  assertUserId(userId);
  const row: Record<string, string | null> = {};

  try {
    if ("banner" in update) row.banner = parseBackground(update.banner);
    if ("avatar" in update) row.avatar = parseBackground(update.avatar);
    if (update.showcase && "background" in update.showcase) {
      row.showcase_background = parseBackground(update.showcase.background);
    }
  } catch {
    throw new ProfileError("INVALID_INPUT");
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
    if (error) throw error;
  }
  return getProfileSettings(userId);
}

/** Procura pessoas que já jogaram, pelo nome de usuário ou apelido. */
export async function searchPlayers(query: string) {
  const term = query.trim().replace(/[%_,()\\]/g, "").slice(0, 32);
  if (term.length < 2) return [];
  const { data, error } = await supabase
    .from("user_daily_pack")
    .select("user_id, user_name, display_name")
    .or(`user_name.ilike.%${term}%,display_name.ilike.%${term}%`)
    .order("updated_at", { ascending: false })
    .limit(10);
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.user_id as string,
    name: (row.display_name ?? row.user_name ?? "Jogador") as string,
    username: (row.user_name ?? null) as string | null,
  }));
}
