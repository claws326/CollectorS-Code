import { z } from "zod";
import {
  defaultHoloType,
  holoKeywords,
  isHoloKeyword,
  normalizeHoloWord,
  onlyModifiers,
  type HoloKeyword,
} from "../holo/efeitos.js";

// Validação do catalog/cards.json, sem depender do .env: usada pelo bot e pelos scripts.

const idPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const storagePathPattern = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9/_.-]{0,199}$/;

export function isValidStoragePath(path: string) {
  return storagePathPattern.test(path);
}

const storagePath = z
  .string()
  .refine(isValidStoragePath, "Caminho de arquivo inválido no bucket.");

export const frameStyles = ["borda", "classica", "arte-inteira", "nenhuma"] as const;
export const focusOptions = ["auto", "topo", "centro", "base"] as const;

export type FrameStyle = (typeof frameStyles)[number];
export type Focus = (typeof focusOptions)[number];

/**
 * "holo-type": palavras dos efeitos de src/holo/efeitos.ts, como classes de CSS.
 * Aceita "ouro purpurina", "ouro, purpurina" ou ["ouro", "purpurina"].
 */
const holoTypeSchema = z
  .union([z.string(), z.array(z.string())])
  .transform((value, ctx) => {
    const words = (Array.isArray(value) ? value : [value])
      .flatMap((entry) => entry.split(/[\s,]+/))
      .map(normalizeHoloWord)
      .filter(Boolean);
    const unknown = words.filter((word) => !isHoloKeyword(word));
    if (unknown.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Efeito holográfico desconhecido: ${unknown.join(", ")}. Disponíveis: ${holoKeywords.join(", ")}.`,
      });
      return z.NEVER;
    }
    return [...new Set(words)] as HoloKeyword[];
  });

/** Climas prontos para o mostruário. */
export const weathers = ["doces"] as const;

/** Nome de uma imagem do clima: só o arquivo, sem pastas (fica em web/public/clima/). */
export const weatherPiecePattern = /^[A-Za-z0-9][A-Za-z0-9_-]*\.(png|webp|svg)$/i;
export const maxWeatherPieces = 8;

/** Texto opcional: "" conta como não preenchido. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => value || undefined);

const raritySchema = z.object({
  id: z.string().regex(idPattern),
  name: z.string().min(1),
  /** Nome em inglês (opcional; sem ele, usa "name"). */
  "name-en": optionalText(40),
  symbol: z.string().min(1),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  /**
   * Chance de sair no pacote, em relação às outras raridades (50, 25, 15…). Sem o campo, vale 1.
   * Uma raridade sem carta ativa não conta: a chance dela é repartida entre as outras.
   */
  chance: z.number().min(0).max(1000).default(1),
  holo: z.boolean().default(false),
  /** Efeito padrão das cartas desta raridade (cada carta pode trocar o seu). */
  "holo-type": holoTypeSchema.optional(),
});

const cardSchema = z.object({
  id: z.string().regex(idPattern, "IDs usam letras minúsculas, números, - e _."),
  name: z.string().min(1).max(80),
  rarity: z.string(),
  /** Arte original (catalog/images). Com moldura, o upload monta a carta final. */
  image: storagePath,
  mask: storagePath.optional(),
  holo: z.boolean().optional(),
  /** Efeito(s) holográfico(s) desta carta. Ignorado se o holo estiver desligado. */
  "holo-type": holoTypeSchema.optional(),
  description: z.string().max(300).optional(),
  /** Descrição em inglês (opcional; sem ela, usa "description"). */
  "description-en": optionalText(300),
  /** Coleção da carta (aparece embaixo do nome). */
  collection: optionalText(60),
  /** Quem desenhou a carta (aparece embaixo da descrição). */
  artist: optionalText(60),
  sticker: z.string().regex(/^\d{1,20}$/).optional(),
  active: z.boolean().default(true),
  /**
   * Carta especial: não sai em pacote, não conta em coleção nem prêmio, e só quem tem sabe que ela existe.
   * O Pedro entrega à mão (npm run carta:entregar).
   */
  special: z.boolean().default(false),
  /**
   * Dia em que a carta estreia (AAAA-MM-DD, no fuso PACK_TIME_ZONE). Antes dele, ninguém sabe que ela existe.
   * Sem o campo, a carta vale desde já.
   */
  release: z
    .string()
    .refine((value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toJSON()?.slice(0, 10) === value, 'A data de "release" precisa existir e estar no formato AAAA-MM-DD, por exemplo "2027-02-08".')
    .optional(),
  /** Carta só de teste (arte sem licença): existe apenas no modo de teste (npm run start:teste). */
  test: z.boolean().default(false),
  /**
   * borda (padrão: só a borda + a arte preenchendo a carta, sem textos), classica (com nome e
   * descrição), arte-inteira (textos sobre a arte) ou nenhuma (a imagem já é a carta pronta).
   */
  frame: z.enum(frameStyles).default("borda"),
  /** Qual parte da arte manter ao recortar: centro (padrão), topo, base ou auto (o sharp escolhe). */
  focus: z.enum(focusOptions).default("centro"),
});

/**
 * Álbum: uma coleção menor, com um número fixo de vagas. As cartas dele são as
 * cartas ativas cujo "collection" é igual ao do álbum, na ordem do catálogo.
 */
const albumSchema = z.object({
  id: z.string().regex(idPattern, "IDs usam letras minúsculas, números, - e _."),
  /** Nome mostrado (ex.: "Doces de Sonaria"). */
  title: z.string().trim().min(1).max(80),
  /** Nome em inglês (opcional; sem ele, usa "title"). */
  "title-en": optionalText(80),
  /** Valor do campo "collection" das cartas que entram neste álbum. */
  collection: z.string().trim().min(1).max(60),
  /** Número de vagas. Vagas sem carta aparecem como "Em breve". */
  size: z.number().int().min(1).max(200),
  description: optionalText(200),
  /** Descrição em inglês (opcional; sem ela, usa "description"). */
  "description-en": optionalText(200),
  /** Título de perfil de quem completa o álbum (sem ele, "Coleção <nome>"). Evite palavras com gênero. */
  "reward-title": optionalText(40),
  "reward-title-en": optionalText(40),
  /** Clima do mostruário, também prêmio do álbum (visual em web/src/clima.css). */
  weather: z.enum(weathers).optional(),
  /**
   * Imagens que caem no clima, no lugar dos emojis (arquivos em web/public/clima/).
   * Sem esta lista, o clima usa os emojis de sempre.
   */
  "weather-pieces": z
    .array(z.string().trim().regex(weatherPiecePattern, 'Use só o nome do arquivo, com letras, números, - ou _, terminado em .png, .webp ou .svg (ex.: "bala.png").'))
    .min(1)
    .max(maxWeatherPieces, `No máximo ${maxWeatherPieces} imagens no clima.`)
    .optional(),
});

/** Trocas entre pessoas. Sem este bloco no cards.json, elas ficam desligadas e não aparecem em lugar nenhum. */
const tradesSchema = z
  .object({
    enabled: z.boolean().default(false),
    "per-day": z.number().int().min(1).max(20).default(1),
    /** Conta nova não troca: pacotes abertos e dias desde o primeiro. */
    "min-packs": z.number().int().min(0).max(100).default(3),
    "min-days": z.number().int().min(0).max(90).default(3),
  })
  .strict();

const catalogSchema = z
  .object({
    rarities: z.array(raritySchema).min(1),
    cards: z.array(cardSchema),
    albums: z.array(albumSchema).default([]),
    /** Pontos (cartas repetidas) para trocar por uma carta que falta. */
    pointsPerCard: z.number().int().min(1).max(1000).default(10),
    trades: tradesSchema.default({}),
  })
  .superRefine((catalog, ctx) => {
    const albumIds = new Set<string>();
    catalog.albums.forEach((album, index) => {
      if (albumIds.has(album.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["albums", index, "id"], message: `ID de álbum repetido: ${album.id}` });
      }
      albumIds.add(album.id);
      const pieces = album["weather-pieces"];
      if (pieces && !album.weather) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["albums", index, "weather-pieces"],
          message: `O álbum "${album.title}" tem "weather-pieces", mas não tem "weather". Preencha "weather" (ex.: "doces") para o clima aparecer.`,
        });
      }
      const repeated = pieces?.filter((name, at) => pieces.findIndex((other) => other.toLowerCase() === name.toLowerCase()) !== at);
      if (repeated?.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["albums", index, "weather-pieces"],
          message: `Imagem repetida no clima do álbum "${album.title}": ${[...new Set(repeated)].join(", ")}.`,
        });
      }
      const count = catalog.cards.filter((card) => card.active && !card.special && card.collection === album.collection).length;
      if (count > album.size) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["albums", index, "size"],
          message: `O álbum "${album.title}" tem ${album.size} vagas, mas a coleção "${album.collection}" tem ${count} cartas ativas. Aumente "size".`,
        });
      }
    });

    const rarityIds = new Set(catalog.rarities.map((rarity) => rarity.id));
    const ids = new Set<string>();
    const names = new Set<string>();

    catalog.cards.forEach((card, index) => {
      if (!rarityIds.has(card.rarity)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["cards", index, "rarity"],
          message: `Raridade "${card.rarity}" não existe em "rarities".`,
        });
      }
      if (card.special && card.active && !card.test && !card.artist) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["cards", index, "artist"],
          message: `A carta especial "${card.name}" precisa do nome de quem desenhou.`,
        });
      }
      if (ids.has(card.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cards", index, "id"], message: `ID repetido: ${card.id}` });
      }
      if (names.has(card.name.toLowerCase())) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cards", index, "name"], message: `Nome repetido: ${card.name}` });
      }
      ids.add(card.id);
      names.add(card.name.toLowerCase());
    });
  });

export type Rarity = z.infer<typeof raritySchema>;

export type Album = z.infer<typeof albumSchema> & {
  /** Cartas do álbum, na ordem das vagas (ativas, na ordem do catálogo). No bot, só as que já estrearam. */
  cardIds: string[];
};
export type RawCard = z.infer<typeof cardSchema>;

export type ParsedCard = Omit<RawCard, "holo" | "holo-type"> & {
  holo: boolean;
  /** Palavras do holo-type valendo para a carta. Vazio quando o holo está desligado. */
  holoType: HoloKeyword[];
  rarityInfo: Rarity;
  rarityRank: number;
  /** Posição no catálogo (#001, #002…). */
  number: number;
};

/**
 * Valida o JSON do catálogo e completa cada carta com a raridade e o número.
 * includeTest: false = as cartas de teste somem por completo (como se não estivessem no arquivo).
 */
export function parseCatalog(raw: unknown, { includeTest }: { includeTest: boolean }) {
  const parsed = catalogSchema.safeParse(raw);
  if (!parsed.success) {
    // Nas cartas, diz também o nome: só o número da posição não ajuda a achar.
    const nameOf = (path: (string | number)[]) => {
      const card = path[0] === "cards" ? (raw as { cards?: { name?: unknown }[] }).cards?.[Number(path[1])] : undefined;
      return typeof card?.name === "string" ? ` (${card.name})` : "";
    };
    const issues = parsed.error.issues
      .map((issue) => `  • ${issue.path.join(".")}${nameOf(issue.path)}: ${issue.message}`)
      .join("\n");
    throw new Error(`catalog/cards.json é inválido:\n${issues}`);
  }

  const rarities = parsed.data.rarities;
  const rarityById = new Map(rarities.map((rarity, rank) => [rarity.id, { rarity, rank }]));

  const allCards: ParsedCard[] = parsed.data.cards.map(({ "holo-type": cardHoloType, ...card }, index) => {
    const { rarity, rank } = rarityById.get(card.rarity)!;
    // "holo": false (na carta, ou na raridade sem a carta dizer o contrário) desliga
    // o holo inteiro: qualquer "holo-type" é ignorado.
    const holo = card.holo ?? rarity.holo;
    const inherited = rarity["holo-type"] ?? defaultHoloType;
    let holoType: HoloKeyword[] = [];
    if (holo) {
      holoType = cardHoloType ?? inherited;
      // Só modificadores na carta ("intenso"): vale o efeito da raridade, modificado.
      if (cardHoloType && onlyModifiers(cardHoloType)) holoType = [...new Set([...inherited, ...cardHoloType])];
    }
    return {
      ...card,
      holo,
      holoType,
      rarityInfo: rarity,
      rarityRank: rank,
      number: index + 1,
    };
  });

  const cards = allCards.filter((card) => includeTest || !card.test);

  const albums: Album[] = parsed.data.albums.map((album) => ({
    ...album,
    cardIds: cards.filter((card) => card.active && !card.special && card.collection === album.collection).map((card) => card.id),
  }));

  return { rarities, cards, albums, pointsPerCard: parsed.data.pointsPerCard, trades: parsed.data.trades };
}

/** Arquivo gerado pelo upload: caminhos das cartas montadas (com moldura) no bucket. */
export type RenderManifest = {
  cards: Record<string, { image: string; mask: string; hash: string; /** Desenho neutro no lugar da arte (--neutras). */ neutral?: boolean }>;
};
