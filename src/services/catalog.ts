import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseCatalog, type Album, type ParsedCard, type RenderManifest } from "./catalog-schema.js";

export type { Album, Rarity } from "./catalog-schema.js";

// O catálogo fica versionado no projeto (catalog/cards.json).
// O banco guarda apenas imagens (Storage) e dados dos usuários.
const catalogPath = fileURLToPath(new URL("../../catalog/cards.json", import.meta.url));
// Gerado pelo `npm run catalog:upload`: onde estão as cartas montadas (com moldura).
const manifestPath = fileURLToPath(new URL("../../catalog/gerado.json", import.meta.url));

/** Modo de teste: ligado só pelos comandos npm run start:teste e npm run dev. */
export const testMode = process.argv.includes("--teste");
/**
 * Teste com colaboradores (npm run start:colaboradores): as cartas de teste aparecem, com imagem neutra,
 * mas o ritmo é o do jogo de verdade (1 pacote por dia, até 7 guardados).
 */
export const collaboratorMode = !testMode && process.argv.includes("--colaboradores");

export type CatalogCard = ParsedCard & {
  /** Arquivo usado no Discord, no álbum e no GIF (carta montada ou a própria imagem). */
  imagePath: string;
  maskPath: string | null;
};

function readJson(path: string) {
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as unknown;
  } catch (error) {
    throw new Error(`Não consegui ler ${path}: ${String(error)}`);
  }
}

function loadCatalog() {
  const { rarities, cards: parsed, albums, pointsPerCard, trades } = parseCatalog(readJson(catalogPath), { includeTest: testMode || collaboratorMode });
  const manifest: RenderManifest = existsSync(manifestPath)
    ? (readJson(manifestPath) as RenderManifest)
    : { cards: {} };

  // Neste teste, artistas veem a tela: nenhuma arte sem licença pode aparecer.
  if (collaboratorMode) {
    const unsafe = parsed.filter((card) => card.active && card.test && !manifest.cards?.[card.id]?.neutral);
    if (unsafe.length) {
      throw new Error(
        `Não liguei: estas cartas de teste ainda estão com a arte sem licença: ${unsafe.map((card) => card.name).join(", ")}.\n` +
          `Rode "npm run catalog:upload -- --neutras" e tente de novo.`,
      );
    }
  }

  const missing: string[] = [];

  const cards: CatalogCard[] = parsed.map((card) => {
    let imagePath = card.image;
    let maskPath = card.mask ?? null;

    if (card.frame !== "nenhuma") {
      const rendered = manifest.cards?.[card.id];
      if (rendered) {
        imagePath = rendered.image;
        maskPath = rendered.mask;
      } else {
        missing.push(card.id);
      }
    }

    return {
      ...card,
      imagePath,
      maskPath,
    };
  });

  if (missing.length) {
    console.warn(
      `⚠ Cartas sem moldura montada (${missing.join(", ")}). Rode "npm run catalog:upload" e reinicie o bot.`,
    );
  }

  const uncredited = cards.filter((card) => card.active && !card.test && !card.artist).map((card) => card.name);
  if (uncredited.length) {
    console.warn(`⚠ Cartas sem o crédito do artista (${uncredited.join(", ")}). Preencha "artist" em catalog/cards.json.`);
  }

  // Álbum de cada carta (o primeiro, se a coleção estiver em mais de um).
  const albumByCard = new Map<string, Album>();
  for (const album of albums) {
    for (const id of album.cardIds) if (!albumByCard.has(id)) albumByCard.set(id, album);
  }

  return {
    rarities,
    cards,
    albums,
    pointsPerCard,
    trades,
    byId: new Map(cards.map((card) => [card.id, card])),
    albumById: new Map(albums.map((album) => [album.id, album])),
    albumByCard,
  };
}

export const catalog = loadCatalog();

export function getCard(id: string) {
  return catalog.byId.get(id);
}

export function getAlbum(id: string) {
  return catalog.albumById.get(id);
}

/** Álbum do qual a carta faz parte (ou undefined). */
export function albumOfCard(cardId: string) {
  return catalog.albumByCard.get(cardId);
}

export function findCardByName(name: string) {
  const normalized = name.trim().toLowerCase();
  return catalog.cards.find((card) => card.name.toLowerCase() === normalized);
}

/** Carta que qualquer pessoa pode conseguir: ativa e não especial. */
export function isObtainable(card: CatalogCard | undefined): card is CatalogCard {
  return Boolean(card?.active && !card.special);
}

/** Cartas que saem em pacote e contam no progresso. */
export function activeCards() {
  return catalog.cards.filter(isObtainable);
}

/** Ordena do mais comum para o mais raro e, dentro da raridade, por nome. */
export function compareCards(a: CatalogCard, b: CatalogCard) {
  return a.rarityRank - b.rarityRank || a.name.localeCompare(b.name, "pt-BR");
}
