import { createHash } from "node:crypto";
import { env } from "../env.js";

const discordApi = "https://discord.com/api/v10";

export type DiscordUser = {
  id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
};

/** Troca o "code" do OAuth2 (Activity ou login web) por um access_token. */
export async function exchangeCode(code: string, redirectUri?: string) {
  const body = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID,
    client_secret: env.DISCORD_CLIENT_SECRET,
    grant_type: "authorization_code",
    code,
  });
  if (redirectUri) body.set("redirect_uri", redirectUri);

  const response = await fetch(`${discordApi}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Discord recusou o código OAuth (${response.status}): ${detail.slice(0, 200)}`);
  }

  return (await response.json()) as { access_token: string; expires_in: number; scope: string };
}

type CachedUser = { user: DiscordUser; expiresAt: number };
const userCache = new Map<string, CachedUser>();
const userCacheTtl = 5 * 60 * 1000;
/** Consultas em andamento: várias imagens pedidas juntas geram uma só chamada ao Discord. */
const pendingUsers = new Map<string, Promise<DiscordUser | null>>();

function tokenKey(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** Valida o access_token no Discord e devolve o usuário (com cache curto). */
export async function userFromToken(token: string): Promise<DiscordUser | null> {
  if (!token || token.length > 200) return null;

  const key = tokenKey(token);
  const cached = userCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.user;

  const pending = pendingUsers.get(key);
  if (pending) return pending;
  const task = fetchUser(token, key).finally(() => pendingUsers.delete(key));
  pendingUsers.set(key, task);
  return task;
}

async function fetchUser(token: string, key: string): Promise<DiscordUser | null> {
  // /oauth2/@me também diz para qual aplicativo a chave foi feita. Sem essa conferência, o dono
  // de outro app em que a pessoa entrou poderia usar a chave de lá para agir como ela aqui.
  const response = await fetch(`${discordApi}/oauth2/@me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    userCache.delete(key);
    return null;
  }

  const { application, user } = (await response.json()) as { application?: { id: string }; user?: DiscordUser };
  if (!user || application?.id !== env.DISCORD_CLIENT_ID) return null;
  if (userCache.size > 2000) userCache.clear();
  userCache.set(key, { user, expiresAt: Date.now() + userCacheTtl });
  return user;
}

/** Caminho do avatar servido pelo próprio servidor (a CSP da Activity bloqueia CDNs externos). */
export function avatarUrl(user: DiscordUser) {
  if (!user.avatar) {
    const index = Number((BigInt(user.id) >> 22n) % 6n);
    return `/avatar/default/${index}.png`;
  }
  return `/avatar/${user.id}/${user.avatar}.png`;
}

const avatarPattern = /^\/avatar\/(?:default\/([0-5])|(\d{1,20})\/(a_)?([0-9a-f]{32}))\.png$/;

/** Converte /avatar/... na URL do CDN do Discord (ou null se o caminho for inválido). */
export function discordAvatarSource(path: string) {
  const match = avatarPattern.exec(path);
  if (!match) return null;
  const [, defaultIndex, userId, animated, hash] = match;
  if (defaultIndex) return `https://cdn.discordapp.com/embed/avatars/${defaultIndex}.png`;
  return `https://cdn.discordapp.com/avatars/${userId}/${animated ?? ""}${hash}.png?size=256`;
}
