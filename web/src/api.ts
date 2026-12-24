import { getLang, t } from "./i18n";

// Dentro do Discord a página roda num iframe em <app_id>.discordsays.com,
// e o Discord passa frame_id na URL. As chamadas vão pelo proxy (/.proxy).
export const inDiscord = new URLSearchParams(location.search).has("frame_id");
const base = inDiscord ? "/.proxy" : "";

export function resolveUrl(path: string) {
  return path.startsWith("/") ? base + path : path;
}

export type Rarity = { id: string; name: string; nameEn: string | null; symbol: string; color: string; holo: boolean; /** Chance no pacote, em %. */ chance: number };

export type Card = {
  id: string;
  /** Vem também nas cartas que faltam, para a pessoa saber qual escolher. Arte e textos não vêm. */
  name: string;
  rarity: string;
  /** Carta entregue à mão: só chega aqui para quem tem, e não conta no progresso. */
  special: boolean;
  description: string | null;
  descriptionEn: string | null;
  collection: string | null;
  artist: string | null;
  /** Álbum do qual a carta faz parte. */
  album: string | null;
  holo: boolean;
  /** Efeitos (classes .holo--<efeito> de holo.css), já sem combinações nem modificadores. */
  holoEffects: string[];
  /** Força do holo (modificadores suave/intenso). */
  holoStrength: number;
  /** Modificador "pulso". */
  holoPulse: boolean;
  /** Link temporário da imagem (use loadMedia, de media.ts); null se a pessoa não pode ver a carta. */
  image: string | null;
  /** Versão menor, para grades e listas. */
  thumb: string | null;
  mask: string | null;
};

/** Carta recebida no pacote; quantity = quantas a pessoa tem agora (1 = nova). */
export type OpenedCard = { id: string; quantity: number; card: Card };

/** Álbum: coleção menor com um número fixo de vagas (definido no cards.json). */
export type Album = {
  id: string;
  title: string;
  titleEn: string | null;
  description: string | null;
  descriptionEn: string | null;
  size: number;
  /** Cartas do álbum, na ordem das vagas. Vagas além delas ficam "Em breve". */
  cards: string[];
  /** Prêmio de quem completa: um título e, em alguns álbuns, um clima para o mostruário. */
  reward: {
    id: string;
    name: string;
    nameEn: string;
    weather: Weather | null;
    /** Imagens que caem no clima (arquivos em /clima/). Vazio = os emojis de sempre. */
    weatherPieces: string[];
  };
};

/** Climas do mostruário (visual em clima.css). */
export type Weather = "doces";

/** Pontos das repetidas e a carta escolhida (null = falta escolher). */
export type Progress = {
  points: number;
  goal: number;
  target: string | null;
  /** Com todas as cartas: o próximo item de perfil que a barra libera. */
  item: ProfileItem | null;
};

/** Item de perfil: um fundo de prêmio ("preset:<id>"). */
export type ProfileItem = { id: string; kind: "fundo"; value: string; name: string; nameEn: string };

/** Quem está do outro lado da troca. O ID não vem. */
export type TradePerson = { name: string; username: string | null };

type TradeSides = {
  id: number;
  code: string | null;
  status: "aberta" | "proposta" | "recusada";
  expiresAt: string;
  /** Número da proposta: vai junto na confirmação (se mudou, o servidor recusa). */
  proposal: number;
  give: Card | null;
  get: Card | null;
  other: TradePerson | null;
  /** Esta pessoa já confirmou (o lado dela fica verde). */
  myOk: boolean;
  /** A outra pessoa já confirmou. */
  theirOk: boolean;
  /** Os dois confirmaram: milissegundos até a troca acontecer. null = ainda falta alguém. */
  msLeft: number | null;
};

/** Tela de trocas. on: false = a pessoa ainda não ligou. barrier: por que não pode trocar agora. */
export type Trades = { perDay: number; minPacks: number; minDays: number } & (
  | { on: false }
  | {
      on: true;
      barrier: "OFF" | "NEW_ACCOUNT" | "LIMIT" | null;
      offer: TradeSides | null;
      proposal: TradeSides | null;
      /** Resultados que a pessoa ainda não viu. */
      results: { done: boolean; get: Card | null; other: TradePerson | null }[];
    }
);

/** Oferta achada por um código, com as repetidas que servem. */
export type FoundOffer = { from: TradePerson | null; card: Card; choices: { id: string; quantity: number }[] };

/** Resposta da troca de pontos por um item. */
export type RedeemedItem = { after: { progress: Progress | null; rewards: string[] } | null };

/** Resposta da troca de pontos por uma carta. */
export type Redeemed = { card: Card; /** null = gravado, mas o servidor não leu o estado novo (busque /api/me). */ after: { progress: Progress | null; rewards: string[] } | null };

export type PackSummary = {
  newCards: number;
  repeated: number;
  /** Coleção mais perto de completar, só com as cartas que já existem. */
  album: { id: string; have: number; total: number } | null;
  /** Álbuns completados agora. */
  completed: string[];
};

/** Resposta da abertura de um pacote. */
export type PackResult = {
  cards: OpenedCard[];
  /** null = gravado, mas o servidor não leu o estado novo (busque /api/me). */
  after: { pack: PackStatus; progress: Progress | null; rewards: string[] } | null;
  summary: PackSummary;
};

/** Posição e tamanho de uma carta no álbum, em % da largura da página (página 4:5, y até 125). */
export type SlotLayout = { x: number; y: number; w: number; z: number };
export type AlbumLayout = Record<string, SlotLayout>;

export type BackgroundOption = { id: string; name: string; nameEn: string; /** Prêmio que libera o fundo. */ item: string | null };

export type Catalog = {
  cardsPerPack: number;
  rarities: Rarity[];
  cards: Card[];
  albums: Album[];
  /** Fundos prontos da plataforma (banner, foto, mostruário, álbuns). */
  backgrounds: BackgroundOption[];
  /** Itens de perfil, na ordem em que são liberados. */
  items: ProfileItem[];
  pieces: Piece[];
  testReward: TitleReward;
  /** Dia da próxima estreia de cartas (AAAA-MM-DD), ou null. */
  nextRelease: string | null;
};

export type PieceKind = "forma" | "destaque" | "moldura" | "estampa" | "disposicao";
/** Onde cada peça vai. "estampa" é a do banner e "estampa-display" a do Display. */
export type LookKey = PieceKind | "estampa-display";
/** "destaque" aceita também uma cor livre ("#rrggbb"). */
export type Look = Record<LookKey, string | null>;

/** Peça para personalizar o perfil (visual em pecas.css). cards e reward: o que falta para liberar. */
export type Piece = { kind: PieceKind; id: string; name: string; nameEn: string; color?: string; cards?: number; reward?: string };
/** Prêmio de título que não vem de álbum. */
export type TitleReward = { id: string; name: string; nameEn: string };

/** Personalização do perfil. Fundos: "#rrggbb", "preset:<id>" ou null (padrão / foto do Discord). */
export type ProfileSettings = {
  banner: string | null;
  avatar: string | null;
  showcase: { cardId: string | null; leftId: string | null; rightId: string | null; background: string | null };
  /** Outras pessoas podem ver o perfil e achá-lo na busca. Começa fechado. */
  isPublic: boolean;
  /** Título escolhido ("album:<id>"), ou null. */
  title: string | null;
  /** Peças escolhidas (null = padrão). */
  look: Look;
  /** Fundo atrás da página inteira do perfil (null = padrão). */
  pageBackground: string | null;
  /** Descrição do perfil, até 100 caracteres. */
  bio: string | null;
};

export type PublicUser = { id: string; name: string; username: string | null; avatar: string };

/** Perfil de alguém (o próprio ou de outra pessoa). */
export type ProfileData = {
  user: PublicUser;
  isMe: boolean;
  profile: ProfileSettings;
  collection: { id: string; quantity: number }[];
  /** Cartas (completas) que essa pessoa tem. */
  cards: Card[];
  /** Arrumação e fundo salvos, por álbum. */
  albums: Record<string, { layout: AlbumLayout; background: string | null }>;
  /** Prêmios ganhos ("album:<id>"). */
  rewards: string[];
};

export type PackStatus = { available: boolean; /** Nunca abriu um pacote. */ first: boolean; /** Pacotes guardados agora, e o máximo. */ count: number; max: number; claimDay: string; nextResetAt: string; timeZone: string };

export type Me = {
  user: { id: string; name: string; username: string; avatar: string };
  collection: { id: string; quantity: number; obtainedAt: string }[];
  pack: PackStatus;
  /** Cartas favoritas da pessoa. */
  favorites: string[];
  /** Quantas pessoas favoritaram cada carta. */
  favoriteCounts: Record<string, number>;
  /** Banner, foto e mostruário. */
  profile: ProfileSettings;
  /** null = o banco ainda não tem os pontos (a tela esconde a barra). */
  progress: Progress | null;
  rewards: string[];
  /** O que já viu uma vez: "convite" e "cena:<álbum>". null = o banco ainda não guarda isso. */
  seen: string[] | null;
  /** Bot ligado no modo de teste: pacotes sem espera. */
  testMode: boolean;
  /** null = trocas desligadas na plataforma: nada delas aparece. notice: o aviso da tela principal. */
  trades: { on: boolean; notice: "resposta" | "resultado" | null } | null;
};

export type Config = { name: string; clientId: string; webLogin: boolean };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const tokenKey = "sonaria.token";
let token: string | null = null;

export function setToken(value: string | null, persist = false) {
  token = value;
  if (!persist) return;
  if (value) sessionStorage.setItem(tokenKey, value);
  else sessionStorage.removeItem(tokenKey);
}

export function storedToken() {
  return sessionStorage.getItem(tokenKey);
}

/** Baixa uma imagem de carta: o servidor só entrega com o login no cabeçalho. */
export async function fetchMedia(path: string) {
  const response = await fetch(resolveUrl(path), { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!response.ok) throw new ApiError(response.status, `HTTP_${response.status}`, "Image unavailable.");
  return response.blob();
}

let onSignInExpired: (() => void) | null = null;

/** O que fazer se o login vencer com o app já aberto. */
export function whenSignInExpires(action: () => void) {
  onSignInExpired = action;
}

/**
 * A resposta não chegou, ou o servidor falhou no meio: não dá para saber se a ação foi gravada.
 * Uma recusa clara (carta inválida, sem pacotes…) não entra aqui.
 */
export const isUncertain = (error: unknown) => !(error instanceof ApiError) || error.status >= 500;

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  // Idioma das mensagens do servidor (erros etc.).
  headers.set("X-Sonaria-Lang", getLang());
  if (inDiscord) headers.set("X-Sonaria-Origem", "discord");
  if (init.body) headers.set("Content-Type", "application/json");

  const response = await fetch(resolveUrl(path), { ...init, headers });
  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (response.status === 401) onSignInExpired?.();
    throw new ApiError(
      response.status,
      body.error ?? `HTTP_${response.status}`,
      body.message ?? t().genericError,
    );
  }
  return body as T;
}
