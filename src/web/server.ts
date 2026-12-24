import { randomBytes } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Client } from "discord.js";
import { env } from "../env.js";
import { resolveHolo } from "../holo/efeitos.js";
import { AlbumError, getSavedAlbums, saveAlbum } from "../services/albums.js";
import { backgroundPresets } from "../services/backgrounds.js";
import { activeCards, albumOfCard, catalog, getCard, isObtainable, testMode, upcomingRelease } from "../services/catalog.js";
import {
  cardsPerPack,
  getCollection,
  getPackStatus,
  openPack,
  PackError,
  type PackOwner,
} from "../services/collection.js";
import { rarityChances } from "../services/sorteio.js";
import { FavoriteError, getFavoriteCounts, getUserFavorites, toggleFavorite } from "../services/favorites.js";
import { packSummary } from "../services/resumo.js";
import { getRewards, rewardOf, rewardTitle, syncRewards } from "../services/premios.js";
import { getProgress, redeemTarget, setTarget, TargetError } from "../services/progresso.js";
import { ItemError, profileItems, redeemItem } from "../services/itens.js";
import { pieces, testReward } from "../services/pecas.js";
import {
  closeTrade, findOffer, setTradeOk, getTrades, tradeNotice, markTradesSeen, offerTrade, proposeTrade, setTradesOn, TradeError, tradesEnabled,
  type TradeErrorCode,
} from "../services/trocas.js";
import { deleteUserData } from "../services/dados.js";
import { count, logVisit } from "../services/historico.js";
import { getSeen, markSeen } from "../services/vistos.js";
import { NotReadyError } from "../services/banco.js";
import { getProfileSettings, getStoredName, listPlayers, ProfileError, searchPlayers, updateProfile } from "../services/profile.js";
import { nameMatches } from "../services/perfil-dados.js";
import { avatarUrl, discordAvatarSource, exchangeCode, userFromToken, type DiscordUser } from "./auth.js";
import { compact, compactFile, encodingFor } from "./compactar.js";
import { isMediaSize, reducedImage } from "./imagens.js";
import { isValidMediaLink, signedMediaUrl } from "./links.js";
import { isAiBot, protectionHeaders, robotsTxt, tdmRep } from "./protecao.js";

export const botName = "CollectorS";

const webDist = fileURLToPath(new URL("../../web/dist/", import.meta.url));

const mimeTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

// Só arquivos citados no catálogo podem ser servidos pelo proxy de imagens.
const allowedMedia = new Set(
  catalog.cards.flatMap((card) => [card.imagePath, card.maskPath].filter((path): path is string => Boolean(path))),
);

/** Texto nos dois idiomas; a resposta usa o idioma pedido pela página (cabeçalho X-Sonaria-Lang). */
type Text = { pt: string; en: string };
const tx = (pt: string, en: string): Text => ({ pt, en });
type Lang = keyof Text;

function langOf(req: IncomingMessage): Lang {
  const header = req.headers["x-sonaria-lang"] ?? req.headers["accept-language"];
  const value = (Array.isArray(header) ? header[0] : header) ?? "";
  return value.toLowerCase().startsWith("en") ? "en" : "pt";
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly text: Text,
  ) {
    super(text.pt);
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
}

/** Resposta grande, compactada. Não use em respostas com o token de login. */
async function sendLargeJson(req: IncomingMessage, res: ServerResponse, body: unknown) {
  const encoding = encodingFor(req.headers["accept-encoding"]);
  if (!encoding) return sendJson(res, 200, body);
  const packed = await compact(JSON.stringify(body), encoding, 5);
  res.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Encoding": encoding,
    Vary: "Accept-Encoding",
  });
  res.end(packed);
}

async function readJson(req: IncomingMessage, limit = 8 * 1024): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, tx("Corpo da requisição muito grande.", "Request body too large."));
    chunks.push(chunk as Buffer);
  }
  if (!size) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf-8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    throw new HttpError(400, tx("JSON inválido.", "Invalid JSON."));
  }
}

// Limite simples por IP/usuário para rotas sensíveis.
const hits = new Map<string, { count: number; resetAt: number }>();
function rateLimit(key: string, max: number, windowMs = 60_000) {
  const now = Date.now();
  const entry = hits.get(key);
  if (!entry || entry.resetAt < now) {
    if (hits.size > 10_000) hits.clear();
    hits.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  entry.count++;
  if (entry.count > max) throw new HttpError(429, tx("Muitas requisições. Aguarde um pouco.", "Too many requests. Please wait a moment."));
}

function clientIp(req: IncomingMessage) {
  const forwarded = req.headers["x-forwarded-for"];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim();
  return first || req.socket.remoteAddress || "desconhecido";
}

async function requireUser(req: IncomingMessage): Promise<DiscordUser> {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const user = token ? await userFromToken(token) : null;
  if (!user) throw new HttpError(401, tx("Sessão expirada. Entre novamente.", "Session expired. Please sign in again."));
  return user;
}

function parseCookies(req: IncomingMessage) {
  return Object.fromEntries(
    (req.headers.cookie ?? "")
      .split(";")
      .map((part) => part.trim().split("="))
      .filter(([key, value]) => key && value)
      .map(([key, value]) => [key!, decodeURIComponent(value!)]),
  );
}

/** De onde a pessoa veio, aparelho e idioma: viram contadores sem ID e não são guardados. */
function visitCounters(req: IncomingMessage) {
  return [
    req.headers["x-sonaria-origem"] === "discord" ? "entrada_discord" : "entrada_pagina",
    /Mobi|Android|iPhone|iPad/i.test(req.headers["user-agent"] ?? "") ? "aparelho_celular" : "aparelho_computador",
    `idioma_${langOf(req)}`,
  ];
}

/** Efeitos holográficos já resolvidos: a página só adiciona as classes .holo--<efeito>. */
function holoFields(card: (typeof catalog.cards)[number]) {
  if (!card.holo) return { holoEffects: [], holoStrength: 1, holoPulse: false };
  const holo = resolveHolo(card.holoType);
  return {
    holoEffects: holo.effects,
    holoStrength: holo.strength,
    holoPulse: holo.pulse !== null,
  };
}

/** Carta completa, com links temporários das imagens. Só para quem pode ver a carta. */
function publicCard(card: (typeof catalog.cards)[number], viewerId: string) {
  return {
    id: card.id,
    name: card.name,
    rarity: card.rarity,
    special: card.special,
    description: card.description ?? null,
    descriptionEn: card["description-en"] ?? null,
    collection: card.collection ?? null,
    artist: card.artist ?? null,
    /** Álbum do qual a carta faz parte (botão "Ver álbum"). */
    album: albumOfCard(card.id)?.id ?? null,
    holo: card.holo,
    ...holoFields(card),
    image: signedMediaUrl(card.imagePath, "carta", viewerId),
    thumb: signedMediaUrl(card.imagePath, "grade", viewerId),
    mask: card.maskPath ? signedMediaUrl(card.maskPath, "grade", viewerId) : null,
  };
}

/** Carta que a pessoa ainda não tem: a vaga e o nome (para escolher com os pontos), sem textos nem imagem. */
function lockedCard(card: (typeof catalog.cards)[number]) {
  return {
    id: card.id,
    name: card.name,
    rarity: card.rarity,
    special: false,
    description: null,
    descriptionEn: null,
    collection: card.collection ?? null,
    artist: null,
    album: albumOfCard(card.id)?.id ?? null,
    holo: false,
    holoEffects: [],
    holoStrength: 1,
    holoPulse: false,
    image: null,
    thumb: null,
    mask: null,
  };
}

let discordClient: Client | null = null;

/**
 * Dono do pacote aberto pelo inventory. Na Activity, a página manda o guildId; o servidor só
 * aceita se o bot estiver nesse servidor e a pessoa for membro dele. Serve só para pegar o apelido: não é gravado.
 */
async function packOwnerFrom(user: DiscordUser, guildId: unknown): Promise<PackOwner> {
  const owner: PackOwner = {
    id: user.id,
    userName: user.username,
    displayName: user.global_name ?? user.username,
  };
  if (typeof guildId !== "string" || !/^\d{1,20}$/.test(guildId)) return owner;

  const guild = discordClient?.guilds.cache.get(guildId);
  const member = await guild?.members.fetch(user.id).catch(() => null);
  if (!guild || !member) return owner;
  return { ...owner, displayName: member.displayName };
}

/** Foto do Discord de qualquer pessoa (pelo bot), como caminho do proxy /avatar/. */
async function avatarOf(userId: string) {
  const fetched = await discordClient?.users.fetch(userId).catch(() => null);
  return avatarUrl({
    id: userId,
    username: fetched?.username ?? "",
    global_name: fetched?.globalName ?? null,
    avatar: fetched?.avatar ?? null,
  });
}

/** Perfil de alguém, como os outros veem. */
async function publicProfile(userId: string, viewer: DiscordUser) {
  const isMe = userId === viewer.id;
  // Mesma resposta para perfil fechado e para quem nunca jogou: não revela quem usa a plataforma.
  if (!isMe && !(await getProfileSettings(userId)).isPublic) {
    throw new HttpError(404, tx("Esse perfil está fechado ou não existe.", "This profile is private or doesn't exist."));
  }
  const [stored, collection, profile, albums, rewards] = await Promise.all([
    isMe ? null : getStoredName(userId),
    getCollection(userId),
    getProfileSettings(userId),
    getSavedAlbums(userId),
    getRewards(userId),
  ]);

  // Carta especial dos outros só aparece se estiver no mostruário.
  const shown = isMe ? collection : collection.filter((entry) => !entry.card.special || Object.values(profile.showcase).includes(entry.card.id));
  return {
    user: isMe
      ? { id: viewer.id, name: viewer.global_name ?? viewer.username, username: viewer.username, avatar: avatarUrl(viewer) }
      : {
          id: userId,
          name: stored?.display_name ?? stored?.user_name ?? "Jogador",
          username: stored?.user_name ?? null,
          avatar: await avatarOf(userId),
        },
    isMe,
    profile,
    collection: shown.map((entry) => ({ id: entry.card.id, quantity: entry.quantity })),
    // As cartas dessa pessoa, para o mostruário e os álbuns dela aparecerem para quem visita.
    cards: shown.filter((entry) => entry.card.active).map((entry) => publicCard(entry.card, viewer.id)),
    albums,
    /** Prêmios ganhos por completar coleções ("album:<id>"). */
    rewards: [...rewards],
  };
}

/** Falha ao ler o estado novo depois de gravar: a página recebe null e busca de novo. */
function logAfterSave(error: unknown) {
  console.error("Gravado, mas não consegui ler o estado novo:", error);
  return null;
}

/** Nome e @ do Discord de quem está na troca, sem o ID. */
async function personName(userId: string | null) {
  if (!userId) return null;
  const [current, stored] = await Promise.all([discordClient?.users.fetch(userId).catch(() => null), getStoredName(userId).catch(() => null)]);
  const username = current?.username ?? stored?.user_name ?? null;
  return { name: current?.displayName ?? stored?.display_name ?? username ?? "?", username };
}

/** A tela de trocas. A arte de carta que a pessoa não tem não vai, só o nome, a raridade e a coleção. */
async function tradesView(userId: string) {
  const { "per-day": perDay, "min-packs": minPacks, "min-days": minDays } = catalog.trades;
  const base = { perDay, minPacks, minDays };
  const trades = await getTrades(userId);
  if (!trades.on) return { ...base, on: false };
  const owned = new Set((await getCollection(userId)).map((entry) => entry.card.id));
  const view = (id: string | null) => {
    const card = id ? getCard(id) : undefined;
    return card ? (owned.has(card.id) ? publicCard(card, userId) : lockedCard(card)) : null;
  };
  const { offer, proposal } = trades;
  // Quanto falta da espera de 5 segundos, contado no servidor (o relógio do aparelho pode estar errado).
  const left = (row: { ready_at: string | null }) => (row.ready_at ? Math.max(0, Date.parse(row.ready_at) - Date.now()) : null);
  return {
    ...base,
    on: true,
    barrier: trades.barrier,
    offer: offer && {
      id: offer.id,
      code: offer.code,
      status: offer.status,
      expiresAt: offer.expires_at,
      proposal: offer.proposal,
      give: view(offer.from_card),
      get: view(offer.to_card),
      other: await personName(offer.to_id),
      myOk: offer.from_ok,
      theirOk: offer.to_ok,
      msLeft: left(offer),
    },
    proposal: proposal && {
      id: proposal.id,
      code: proposal.code,
      status: proposal.status,
      expiresAt: proposal.expires_at,
      proposal: proposal.proposal,
      give: view(proposal.to_card),
      get: view(proposal.from_card),
      other: await personName(proposal.from_id),
      myOk: proposal.to_ok,
      theirOk: proposal.from_ok,
      msLeft: left(proposal),
    },
    results: await Promise.all(
      trades.results.map(async ({ row, side }) => ({
        done: row.status === "feita",
        get: view(side === "to" ? row.from_card : row.to_card),
        other: await personName(side === "to" ? row.from_id : row.to_id),
      })),
    ),
  };
}

function tradeErrorMessage(code: TradeErrorCode): Text {
  switch (code) {
    case "OFF":
      return tx("Ligue as trocas para usar um código.", "Turn on trades to use a code.");
    case "NEW_ACCOUNT":
      return tx("As trocas ainda não abriram para a sua conta.", "Trades aren't unlocked for your account yet.");
    case "LIMIT":
      return catalog.trades["per-day"] === 1
        ? tx("Você já fez a troca de hoje. Amanhã dá para fazer outra.", "You've made today's trade. You can make another tomorrow.")
        : tx("Você já fez as trocas de hoje. Amanhã dá para fazer outras.", "You've made today's trades. You can make more tomorrow.");
    case "ALREADY_OPEN":
      return tx("Você já tem uma oferta aberta. Cancele antes de criar outra.", "You already have an open offer. Cancel it before making another.");
    case "ALREADY_PROPOSED":
      return tx("Você já tem uma proposta aberta. Desista dela antes de fazer outra.", "You already have an open proposal. Withdraw it before making another.");
    case "BAD_CODE":
      return tx("Este código não vale. Confira ou peça outro.", "This code isn't valid. Check it or ask for a new one.");
    case "OWN_CODE":
      return tx("Este código é seu. Passe para um amigo.", "This is your own code. Give it to a friend.");
    case "OTHER_CANNOT":
      return tx("A outra pessoa não pode trocar agora.", "The other person can't trade right now.");
    case "SAME_CARD":
      return tx("Essa carta não serve para esta troca.", "That card doesn't work for this trade.");
    case "RARITY":
      return tx("Essas raridades não podem ser trocadas.", "These rarities can't be traded.");
    case "CHANGED":
      return tx("A proposta mudou. Veja a nova antes de confirmar.", "The proposal changed. Check the new one before confirming.");
    case "CANCELLED":
      return tx("Esta troca foi cancelada. Nada mudou.", "This trade was cancelled. Nothing changed.");
    case "DISABLED":
      return tx("As trocas estão desligadas.", "Trades are turned off.");
    default:
      return tx("Uma das cartas não está mais disponível. Nada mudou.", "One of the cards is no longer available. Nothing changed.");
  }
}

function packErrorMessage(error: PackError): Text {
  switch (error.code) {
    case "PACK_ALREADY_OPENED":
      return tx("Você não tem pacotes agora.", "You don't have any packs right now.");
    case "PACK_CHANGED":
      return tx("Esse pacote já foi aberto.", "This pack was already opened.");
    case "NOT_ENOUGH_NEW_CARDS":
      return tx("Os pacotes ainda não estão prontos. O seu continua guardado.", "Packs aren't ready yet. Yours is still saved.");
    default:
      return tx("Não consegui abrir o pacote.", "Couldn't open the pack.");
  }
}

async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL) {
  const route = `${req.method} ${url.pathname}`;
  const lang = langOf(req);

  switch (route) {
    case "GET /api/health":
      return sendJson(res, 200, { ok: true });

    case "GET /api/config":
      return sendJson(res, 200, {
        name: botName,
        clientId: env.DISCORD_CLIENT_ID,
        webLogin: Boolean(env.PUBLIC_URL),
      });

    case "GET /api/catalog": {
      count({ app_tentativa: 1 });
      // Exige login: cada pessoa só recebe a imagem e os textos das cartas que tem.
      const user = await requireUser(req);
      const owned = new Set((await getCollection(user.id)).map((entry) => entry.card.id));
      const chances = rarityChances(catalog.rarities, activeCards());
      return sendLargeJson(req, res, {
        cardsPerPack,
        rarities: catalog.rarities.map(({ id, name, "name-en": nameEn, symbol, color, holo }) => ({
          id,
          name,
          nameEn: nameEn ?? null,
          symbol,
          color,
          holo,
          // Chance no pacote (%), já sem as raridades que não têm carta.
          chance: chances.get(id) ?? 0,
        })),
        // As especiais só vão para quem tem, no fim da lista (o número das outras não muda).
        cards: [...activeCards(), ...catalog.cards.filter((card) => card.active && card.special && owned.has(card.id))].map((card) => (owned.has(card.id) ? publicCard(card, user.id) : lockedCard(card))),
        albums: catalog.albums.map((album) => ({
          id: album.id,
          title: album.title,
          titleEn: album["title-en"] ?? null,
          description: album.description ?? null,
          descriptionEn: album["description-en"] ?? null,
          size: album.size,
          cards: album.cardIds,
          reward: { id: rewardOf(album), ...rewardTitle(album), weather: album.weather ?? null, weatherPieces: album.weather ? (album["weather-pieces"] ?? []) : [] },
        })),
        backgrounds: backgroundPresets.map(({ id, name, nameEn }) => ({
          id,
          name,
          nameEn,
          /** Prêmio que libera este fundo (null = liberado para todos). */
          item: profileItems.find((item) => item.value === `preset:${id}`)?.id ?? null,
        })),
        items: profileItems,
        pieces,
        /** Título de quem participou do primeiro teste. */
        testReward,
        /** Dia da próxima estreia (só a data, sem dizer quais cartas), ou null. */
        nextRelease: upcomingRelease(),
      });
    }

    case "POST /api/token": {
      // Usado pela Activity: o SDK do Discord entrega um "code" e o servidor troca pelo token.
      rateLimit(`token:${clientIp(req)}`, 20);
      const { code } = await readJson(req);
      if (typeof code !== "string" || !code || code.length > 200) {
        throw new HttpError(400, tx("Código ausente.", "Missing code."));
      }
      const token = await exchangeCode(code);
      return sendJson(res, 200, { access_token: token.access_token, expires_in: token.expires_in });
    }

    case "GET /api/me": {
      const user = await requireUser(req);
      logVisit(user.id, visitCounters(req));
      const [collection, pack, favorites, favoriteCounts, profile, seen] = await Promise.all([
        getCollection(user.id),
        getPackStatus(user.id),
        getUserFavorites(user.id),
        getFavoriteCounts(),
        getProfileSettings(user.id),
        getSeen(user.id),
      ]);
      const owned = new Set(collection.map((entry) => entry.card.id));
      const [progress, { earned }] = await Promise.all([getProgress(user.id, owned), syncRewards(user.id, owned)]);
      return sendJson(res, 200, {
        user: {
          id: user.id,
          name: user.global_name ?? user.username,
          username: user.username,
          avatar: avatarUrl(user),
        },
        collection: collection.map((entry) => ({ id: entry.card.id, quantity: entry.quantity, obtainedAt: entry.obtainedAt })),
        pack,
        favorites,
        // Só das cartas que a pessoa pode ver.
        favoriteCounts: Object.fromEntries([...favoriteCounts].filter(([id]) => owned.has(id) || isObtainable(getCard(id)))),
        profile,
        progress,
        rewards: [...earned],
        /** O que a pessoa já viu uma vez (convite e cenas). */
        seen,
        testMode,
        /** null = trocas desligadas: nada delas aparece na tela. */
        trades: await tradeNotice(user.id).catch(() => null),
      });
    }

    case "PUT /api/profile": {
      // Banner, foto e mostruário de quem está logado (só os campos enviados).
      const user = await requireUser(req);
      rateLimit(`profile:${user.id}`, 30);
      const body = await readJson(req);
      try {
        return sendJson(res, 200, { profile: await updateProfile(user.id, body) });
      } catch (error) {
        if (error instanceof ProfileError) {
          const message = (
            error.code === "CARD_NOT_OWNED"
              ? tx("Você só pode mostrar cartas que tem.", "You can only show cards you own.")
              : error.code === "REWARD_NOT_EARNED"
                ? tx("Você ainda não ganhou este prêmio.", "You haven't earned this reward yet.")
                : error.code === "INVALID_BIO"
                  ? tx("A descrição pode ter até 100 caracteres.", "The description can have up to 100 characters.")
                  : tx("Escolha inválida.", "Invalid choice.")
          )[lang];
          return sendJson(res, 400, { error: error.code, message });
        }
        throw error;
      }
    }

    case "POST /api/me/delete": {
      // Apaga tudo de quem está logado. A página pede confirmação antes; o servidor confere.
      const user = await requireUser(req);
      rateLimit(`delete:${user.id}`, 5);
      const { confirm } = await readJson(req);
      if (confirm !== true) throw new HttpError(400, tx("Confirme antes de apagar.", "Please confirm before deleting."));
      await deleteUserData(user.id);
      return sendJson(res, 200, { deleted: true });
    }

    case "POST /api/seen": {
      const user = await requireUser(req);
      rateLimit(`seen:${user.id}`, 30);
      const { item } = await readJson(req);
      // A cena foi pulada: só soma no contador, sem gravar na conta.
      if (item === "cena-pulada") {
        count({ cena_pulada: 1 });
        return sendJson(res, 200, { seen: true });
      }
      if (!(await markSeen(user.id, item))) throw new HttpError(400, tx("Escolha inválida.", "Invalid choice."));
      if (String(item).startsWith("cena:")) count({ cena_vista: 1 });
      return sendJson(res, 200, { seen: true });
    }

    case "PUT /api/target": {
      // Escolhe a carta que os pontos das repetidas vão buscar.
      const user = await requireUser(req);
      rateLimit(`target:${user.id}`, 30);
      const { cardId } = await readJson(req);
      await setTarget(user.id, cardId);
      const owned = new Set((await getCollection(user.id)).map((entry) => entry.card.id));
      return sendJson(res, 200, { progress: await getProgress(user.id, owned) });
    }

    case "POST /api/target/redeem": {
      // Troca a barra cheia pela carta escolhida.
      const user = await requireUser(req);
      rateLimit(`redeem:${user.id}`, 20);
      const { cardId, points } = await readJson(req);
      const card = await redeemTarget(
        { id: user.id, userName: user.username, displayName: user.global_name ?? user.username },
        cardId,
        points,
      );
      // A troca já está gravada: a carta aparece mesmo se a leitura do resto falhar.
      const after = await getCollection(user.id)
        .then((entries) => new Set(entries.map((entry) => entry.card.id)))
        .then((owned) => Promise.all([getProgress(user.id, owned), syncRewards(user.id, owned)]))
        .catch(logAfterSave);
      return sendJson(res, 200, {
        card: publicCard(card, user.id),
        after: after && { progress: after[0], rewards: [...after[1].earned] },
      });
    }

    case "POST /api/item/redeem": {
      // Com todas as cartas, a barra cheia vira um item de perfil.
      const user = await requireUser(req);
      rateLimit(`redeem:${user.id}`, 20);
      const { itemId, points } = await readJson(req);
      const owned = new Set((await getCollection(user.id)).map((entry) => entry.card.id));
      await redeemItem(user.id, owned, itemId, points);
      const after = await Promise.all([getProgress(user.id, owned), getRewards(user.id)]).catch(logAfterSave);
      return sendJson(res, 200, { after: after && { progress: after[0], rewards: [...after[1]] } });
    }

    case "GET /api/trades": {
      const user = await requireUser(req);
      rateLimit(`trades:${user.id}`, 60);
      if (!tradesEnabled()) throw new HttpError(404, tx("Rota não encontrada.", "Route not found."));
      return sendJson(res, 200, await tradesView(user.id));
    }

    case "PUT /api/trades/setting": {
      // Cada pessoa liga e desliga as trocas dela. Desligar cancela o que estiver aberto.
      const user = await requireUser(req);
      rateLimit(`trades:${user.id}`, 60);
      await setTradesOn(user.id, (await readJson(req)).on);
      return sendJson(res, 200, await tradesView(user.id));
    }

    case "POST /api/trades/offer": {
      const user = await requireUser(req);
      rateLimit(`trade-write:${user.id}`, 20);
      await offerTrade(user.id, (await readJson(req)).cardId);
      return sendJson(res, 200, await tradesView(user.id));
    }

    case "POST /api/trades/find": {
      // Poucas tentativas por minuto e por hora: código errado não pode virar adivinhação.
      const user = await requireUser(req);
      rateLimit(`trade-code:${user.id}`, 10);
      rateLimit(`trade-code-hour:${user.id}`, 60, 3_600_000);
      const { fromId, offered, choices } = await findOffer(user.id, (await readJson(req)).code);
      return sendJson(res, 200, {
        from: await personName(fromId),
        card: lockedCard(offered),
        choices: choices.map((entry) => ({ id: entry.card.id, quantity: entry.quantity })),
      });
    }

    case "POST /api/trades/propose": {
      const user = await requireUser(req);
      rateLimit(`trade-code:${user.id}`, 10);
      rateLimit(`trade-code-hour:${user.id}`, 60, 3_600_000);
      const { code, cardId } = await readJson(req);
      await proposeTrade(user.id, code, cardId);
      return sendJson(res, 200, await tradesView(user.id));
    }

    case "POST /api/trades/confirm": {
      // Confirma (ok: true, o lado da pessoa fica verde) ou desfaz a confirmação (ok: false). Com os dois
      // confirmados, a troca acontece sozinha em 5 segundos (src/services/trocas.ts).
      const user = await requireUser(req);
      rateLimit(`trade-write:${user.id}`, 20);
      const { id, proposal, ok } = await readJson(req);
      await setTradeOk(user.id, id, proposal, ok);
      return sendJson(res, 200, await tradesView(user.id));
    }

    case "POST /api/trades/close": {
      // "cancelar" e "recusar" são de quem ofereceu; "desistir", de quem propôs.
      const user = await requireUser(req);
      rateLimit(`trade-write:${user.id}`, 20);
      const { id, action } = await readJson(req);
      await closeTrade(user.id, id, action);
      return sendJson(res, 200, await tradesView(user.id));
    }

    case "POST /api/trades/seen": {
      const user = await requireUser(req);
      rateLimit(`trades:${user.id}`, 60);
      await markTradesSeen(user.id);
      return sendJson(res, 200, { seen: true });
    }

    case "GET /api/players": {
      // Busca de pessoas pelo nome, para ver o perfil delas.
      const user = await requireUser(req);
      rateLimit(`players:${user.id}`, 40);
      const query = url.searchParams.get("q") ?? "";
      const players = await searchPlayers(query);
      // A própria pessoa aparece quando busca pelo nome dela no Discord (@usuário, nome ou apelido), mesmo com
      // o perfil fechado, como no /perfil do Discord. Os outros continuam só com perfil aberto.
      if (!players.some((player) => player.id === user.id)) {
        const stored = await getStoredName(user.id).catch(() => null);
        if (nameMatches(query, [user.username, user.global_name, stored?.display_name, stored?.user_name])) {
          players.unshift({ id: user.id, name: user.global_name ?? user.username, username: user.username });
        }
      }
      return sendJson(res, 200, {
        players: await Promise.all(players.map(async (player) => ({ ...player, avatar: await avatarOf(player.id) }))),
      });
    }

    case "GET /api/players/list": {
      // Lista de perfis abertos, embaixo da busca. Só para quem está logado; quem fechou o perfil não aparece.
      const user = await requireUser(req);
      rateLimit(`players-list:${user.id}`, 30);
      const { players, more } = await listPlayers(Number(url.searchParams.get("from") ?? 0));
      return sendJson(res, 200, {
        players: await Promise.all(players.map(async (player) => ({ ...player, avatar: await avatarOf(player.id) }))),
        more,
      });
    }

    case "POST /api/favorites": {
      // Marca/desmarca uma carta nos favoritos de quem está logado.
      const user = await requireUser(req);
      rateLimit(`favorite:${user.id}`, 60);
      const { cardId } = await readJson(req);
      if (typeof cardId !== "string") throw new HttpError(400, tx("Carta inválida.", "Invalid card."));
      try {
        return sendJson(res, 200, await toggleFavorite(user.id, cardId));
      } catch (error) {
        if (error instanceof FavoriteError) {
          const message = (
            error.code === "CARD_NOT_OWNED"
              ? tx("Você só pode favoritar cartas que tem.", "You can only favorite cards you own.")
              : tx("Carta inválida.", "Invalid card.")
          )[lang];
          return sendJson(res, 409, { error: error.code, message });
        }
        throw error;
      }
    }

    case "POST /api/pack": {
      const user = await requireUser(req);
      rateLimit(`pack:${user.id}`, testMode ? 60 : 6);
      const { guildId, expected } = await readJson(req);
      try {
        const opened = await openPack(await packOwnerFrom(user, guildId), "app", Number.isInteger(expected) ? (expected as number) : null);
        // As cartas já estão gravadas: se algo daqui para baixo falhar, elas aparecem do mesmo jeito.
        const after = await Promise.all([
          getPackStatus(user.id),
          getProgress(user.id, opened.owned),
          syncRewards(user.id, opened.owned),
        ]).catch(logAfterSave);
        const { newCards, repeated, album } = packSummary(opened);
        return sendJson(res, 200, {
          cards: opened.cards.map((entry) => ({ id: entry.card.id, quantity: entry.quantity, card: publicCard(entry.card, user.id) })),
          after: after && { pack: after[0], progress: after[1], rewards: [...after[2].earned] },
          summary: {
            newCards,
            repeated,
            album: album && { id: album.album.id, have: album.have, total: album.total },
            completed: after?.[2].fresh.map((entry) => entry.id) ?? [],
          },
        });
      } catch (error) {
        if (error instanceof PackError) {
          return sendJson(res, 409, { error: error.code, message: packErrorMessage(error)[lang] });
        }
        throw error;
      }
    }
  }

  // GET /api/profile/<id ou "me">: perfil público (banner, foto, mostruário e álbuns).
  const profileRoute = /^\/api\/profile\/(me|\d{1,20})$/.exec(url.pathname);
  if (profileRoute && req.method === "GET") {
    const viewer = await requireUser(req);
    rateLimit(`profile-view:${viewer.id}`, 60);
    const userId = profileRoute[1] === "me" ? viewer.id : profileRoute[1]!;
    const profile = await publicProfile(userId, viewer);
    if (!profile.isMe) count({ visita_perfil: 1 });
    return sendJson(res, 200, profile);
  }

  // PUT /api/albums/<id>: salva a arrumação ({ layout }, null = automática) e/ou o fundo ({ background }).
  const albumRoute = /^\/api\/albums\/([a-z0-9][a-z0-9_-]{0,63})$/.exec(url.pathname);
  if (albumRoute && req.method === "PUT") {
    const user = await requireUser(req);
    rateLimit(`album:${user.id}`, 30);
    const body = await readJson(req, 64 * 1024);
    try {
      return sendJson(res, 200, await saveAlbum(user.id, albumRoute[1]!, body));
    } catch (error) {
      if (error instanceof AlbumError) {
        const message = (
          error.code === "ALBUM_NOT_FOUND"
            ? tx("Álbum não encontrado.", "Album not found.")
            : tx("Arrumação ou fundo inválido.", "Invalid arrangement or background.")
        )[lang];
        return sendJson(res, error.code === "ALBUM_NOT_FOUND" ? 404 : 400, { error: error.code, message });
      }
      throw error;
    }
  }

  throw new HttpError(404, tx("Rota não encontrada.", "Route not found."));
}

async function handleMedia(req: IncomingMessage, res: ServerResponse, url: URL) {
  // O login vai no cabeçalho da requisição: um link copiado e colado no navegador não abre.
  const user = await requireUser(req);
  rateLimit(`media:${user.id}`, 600);
  const path = decodeURIComponent(url.pathname.slice("/media/".length));
  const size = url.searchParams.get("size");
  // Sem um link temporário válido, a resposta é a mesma para qualquer caminho.
  if (!isMediaSize(size) || !isValidMediaLink(path, url.searchParams, user.id)) {
    throw new HttpError(403, tx("Link da imagem inválido ou vencido.", "Invalid or expired image link."));
  }
  if (!allowedMedia.has(path)) throw new HttpError(404, tx("Imagem não encontrada.", "Image not found."));

  const body = await reducedImage(path, size);
  res.writeHead(200, {
    "Content-Type": "image/webp",
    // Nem o navegador nem intermediários (Cloudflare etc.) guardam cópia em disco: a página
    // mantém as imagens só na memória enquanto está aberta (web/src/media.ts).
    "Cache-Control": "private, no-store",
  });
  res.end(body);
}

async function handleAvatar(res: ServerResponse, url: URL) {
  const source = discordAvatarSource(url.pathname);
  if (!source) throw new HttpError(404, tx("Avatar não encontrado.", "Avatar not found."));

  const response = await fetch(source);
  if (!response.ok) throw new HttpError(404, tx("Avatar não encontrado.", "Avatar not found."));
  res.writeHead(200, {
    "Content-Type": response.headers.get("content-type") ?? "image/png",
    "Cache-Control": "public, max-age=86400",
  });
  res.end(Buffer.from(await response.arrayBuffer()));
}

// Login fora do Discord (navegador comum). Só funciona com PUBLIC_URL definido
// e com {PUBLIC_URL}/auth/callback cadastrado nos Redirects do OAuth2.
function redirectUri() {
  return `${env.PUBLIC_URL!.replace(/\/+$/, "")}/auth/callback`;
}

async function handleAuth(req: IncomingMessage, res: ServerResponse, url: URL) {
  if (!env.PUBLIC_URL) throw new HttpError(404, tx("Login web desativado: defina PUBLIC_URL.", "Web login disabled: set PUBLIC_URL."));
  const secure = env.PUBLIC_URL.startsWith("https://") ? "; Secure" : "";

  if (url.pathname === "/auth/login") {
    rateLimit(`login:${clientIp(req)}`, 20);
    const state = randomBytes(16).toString("hex");
    const authorize = new URL("https://discord.com/oauth2/authorize");
    authorize.search = new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID,
      response_type: "code",
      redirect_uri: redirectUri(),
      scope: "identify",
      state,
      prompt: "none",
    }).toString();

    res.writeHead(302, {
      Location: authorize.toString(),
      "Set-Cookie": `sc_state=${state}; HttpOnly; SameSite=Lax; Path=/auth; Max-Age=600${secure}`,
    });
    return res.end();
  }

  if (url.pathname === "/auth/callback") {
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const expected = parseCookies(req).sc_state;
    if (!code || !state || !expected || state !== expected) {
      throw new HttpError(400, tx("Login inválido ou expirado. Tente entrar de novo.", "Invalid or expired sign-in. Please try again."));
    }

    const token = await exchangeCode(code, redirectUri());
    const fragment = new URLSearchParams({
      access_token: token.access_token,
      expires_in: String(token.expires_in),
    });
    res.writeHead(302, {
      Location: `/#${fragment}`,
      "Set-Cookie": `sc_state=; HttpOnly; SameSite=Lax; Path=/auth; Max-Age=0${secure}`,
    });
    return res.end();
  }

  throw new HttpError(404, tx("Rota não encontrada.", "Route not found."));
}

async function serveStatic(req: IncomingMessage, res: ServerResponse, url: URL) {
  const relative = normalize(decodeURIComponent(url.pathname)).replace(/^[/\\]+/, "");
  let file = join(webDist, relative);
  if (!file.startsWith(webDist.endsWith(sep) ? webDist : webDist + sep) && file !== webDist) {
    throw new HttpError(404, tx("Arquivo não encontrado.", "File not found."));
  }

  let info = await stat(file).catch(() => null);
  if (!info?.isFile()) {
    // SPA: qualquer rota sem extensão cai no index.html.
    if (extname(relative)) throw new HttpError(404, tx("Arquivo não encontrado.", "File not found."));
    file = join(webDist, "index.html");
    info = await stat(file).catch(() => null);
    if (!info?.isFile()) {
      throw new HttpError(503, tx("A página ainda não foi gerada. Rode: npm run build:web", "The page hasn't been built yet. Run: npm run build:web"));
    }
  }

  const isAsset = relative.startsWith("assets" + sep) || relative.startsWith("assets/");
  const isText = /\.(html|js|css|svg|json|txt)$/i.test(file);
  const encoding = isText ? encodingFor(req.headers["accept-encoding"]) : null;
  const body = encoding ? await compactFile(file, info.mtimeMs, encoding, () => readFile(file)) : await readFile(file);
  res.writeHead(200, {
    "Content-Type": mimeTypes[extname(file).toLowerCase()] ?? "application/octet-stream",
    "Cache-Control": isAsset ? "public, max-age=31536000, immutable" : "no-cache",
    ...(encoding && { "Content-Encoding": encoding }),
    ...(isText && { Vary: "Accept-Encoding" }),
  });
  res.end(body);
}

/** Falta a migração do banco: avisa o dono no terminal e a pessoa com uma mensagem simples. */
function notReady(error: NotReadyError) {
  console.warn(`⚠ ${error.message}`);
  return new HttpError(503, tx("Essa função ainda não está disponível.", "This feature isn't available yet."));
}

function targetError(error: TargetError | ItemError) {
  const text = {
    NOT_AVAILABLE: tx("Esse item não está disponível. Atualize a página.", "This item isn't available. Refresh the page."),
    INVALID_CARD: tx("Carta inválida.", "Invalid card."),
    CARD_OWNED: tx("Você já tem essa carta. Escolha outra.", "You already have this card. Choose another one."),
    NOT_ENOUGH_POINTS: tx("A barra ainda não está cheia.", "The bar isn't full yet."),
    CHANGED: tx("Sua barra mudou. Atualize a página.", "Your bar has changed. Refresh the page."),
  }[error.code];
  return new HttpError(409, text);
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://localhost");

  // Dentro do Discord, as requisições podem chegar com o prefixo /.proxy.
  if (url.pathname.startsWith("/.proxy/")) {
    url.pathname = url.pathname.slice("/.proxy".length);
  }

  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  // Proteção das artes (src/web/protecao.ts): "não use para IA" em todas as respostas.
  for (const [name, value] of Object.entries(protectionHeaders)) res.setHeader(name, value);

  // Os avisos ficam abertos a todos, inclusive aos robôs de IA, para eles lerem a proibição.
  if (url.pathname === "/robots.txt") {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" });
    return res.end(robotsTxt);
  }
  if (url.pathname === "/.well-known/tdmrep.json") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=3600" });
    return res.end(tdmRep);
  }

  // Robôs de IA conhecidos não acessam nada: nem a página, nem a API, nem as imagens.
  if (isAiBot(req.headers["user-agent"])) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Acesso negado: robôs de inteligência artificial não podem acessar este site.");
  }

  try {
    if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url);
    if (url.pathname.startsWith("/media/")) return await handleMedia(req, res, url);
    if (url.pathname.startsWith("/avatar/")) return await handleAvatar(res, url);
    if (url.pathname.startsWith("/auth/")) return await handleAuth(req, res, url);
    if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, tx("Método não permitido.", "Method not allowed."));
    return await serveStatic(req, res, url);
  } catch (cause) {
    const error = cause instanceof NotReadyError ? notReady(cause) : cause instanceof TargetError || cause instanceof ItemError ? targetError(cause) : cause instanceof TradeError ? new HttpError(cause.code === "DISABLED" ? 404 : 409, tradeErrorMessage(cause.code)) : cause;
    const status = error instanceof HttpError ? error.status : 500;
    if (status >= 500 && !(cause instanceof NotReadyError)) console.error(`Erro em ${req.method} ${url.pathname}:`, error);
    if (status === 500 && ["/api/catalog", "/api/me", "/api/token"].includes(url.pathname)) count({ app_erro: 1 });
    if (res.headersSent) return res.end();
    const message = (error instanceof HttpError ? error.text : tx("Erro interno.", "Internal error."))[langOf(req)];
    if (url.pathname.startsWith("/api/")) return sendJson(res, status, { error: "HTTP_" + status, message });
    res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(message);
  }
}

/** client: o bot do Discord, usado para conferir o servidor e o apelido de quem abre o pacote. */
export function startWebServer(client: Client) {
  discordClient = client;
  const server = createServer((req, res) => void handle(req, res));
  server.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE") {
      console.error(
        `\n✖ A porta ${env.PORT} já está em uso: provavelmente outro "npm start" ainda está aberto.\n` +
          `  Feche o outro terminal (Ctrl+C) ou mude PORT no .env, e rode de novo.\n`,
      );
    } else {
      console.error("✖ Não consegui iniciar a página web:", error);
    }
    // Sem a página, a Activity não funciona: melhor encerrar do que ficar pela metade.
    process.exit(1);
  });
  server.listen(env.PORT, () => {
    console.log(`🌐 Página web / Activity em http://localhost:${env.PORT}`);
  });
  return server;
}
