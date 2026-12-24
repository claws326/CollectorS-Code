import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { env } from "../env.js";
import { isReleased, nextRelease, todayIn } from "./estreia.js";
import { parseCatalog, type Album, type ParsedCard, type RenderManifest } from "./catalog-schema.js";

export type { Album, Rarity } from "./catalog-schema.js";

// O catálogo fica versionado no projeto (catalog/cards.json).
// O banco guarda apenas imagens (Storage) e dados dos usuários.
const catalogPath = fileURLToPath(new URL("../../catalog/cards.json", import.meta.url));
// Gerado pelo `npm run catalog:upload`: onde estão as cartas montadas (com moldura).
const manifestPath = fileURLToPath(new URL("../../catalog/gerado.json", import.meta.url));
// Imagens que caem no clima ("weather-pieces"). O build copia para web/dist/clima/.
const weatherFolders = ["../../web/public/clima/", "../../web/dist/clima/"].map((folder) => fileURLToPath(new URL(folder, import.meta.url)));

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
  const { rarities, cards: parsed, albums: parsedAlbums, pointsPerCard, trades } = parseCatalog(readJson(catalogPath), { includeTest: testMode || collaboratorMode });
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
      // Desenho neutro (--neutras): não é do artista, então o nome dele não aparece. No cards.json, continua.
      artist: manifest.cards?.[card.id]?.neutral ? undefined : card.artist,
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

  const missingPieces = parsedAlbums.flatMap((album) => album["weather-pieces"] ?? []).filter((name) => !weatherFolders.some((folder) => existsSync(folder + name)));
  if (missingPieces.length) {
    console.warn(`⚠ Imagens do clima que não achei (${missingPieces.join(", ")}). Coloque em web/public/clima/ e rode "npm run build".`);
  }

  // Álbum de cada carta (o primeiro, se a coleção estiver em mais de um).
  // A lista de cada álbum é calculada na hora: uma carta entra nele no dia da estreia, sem reiniciar o bot.
  const byId = new Map(cards.map((card) => [card.id, card]));
  const albumByCard = new Map<string, Album>();
  const albums: Album[] = parsedAlbums.map(({ cardIds: all, ...rest }) => {
    const album: Album = {
      ...rest,
      get cardIds() {
        return all.filter((id) => isReleased(byId.get(id)!, today()));
      },
    };
    for (const id of all) if (!albumByCard.has(id)) albumByCard.set(id, album);
    return album;
  });
  // Coleção que ainda vai estrear inteira fica escondida, com nome e tudo.
  const withCards = new Set(parsedAlbums.filter((album) => album.cardIds.length).map((album) => album.id));

  return {
    rarities,
    cards,
    /** Álbuns à vista hoje. */
    get albums() {
      return albums.filter((album) => !withCards.has(album.id) || album.cardIds.length > 0);
    },
    pointsPerCard,
    trades,
    byId,
    albumByCard,
  };
}

const today = () => todayIn(env.PACK_TIME_ZONE);

export const catalog = loadCatalog();

/** Dia da próxima estreia de cartas, ou null. */
export const upcomingRelease = () => nextRelease(catalog.cards.filter((card) => card.active && !card.special), today());

export function getCard(id: string) {
  return catalog.byId.get(id);
}

export function getAlbum(id: string) {
  return catalog.albums.find((album) => album.id === id);
}

/** Álbum do qual a carta faz parte (ou undefined). */
export function albumOfCard(cardId: string) {
  return catalog.albumByCard.get(cardId);
}

export function findCardByName(name: string) {
  const normalized = name.trim().toLowerCase();
  return catalog.cards.find((card) => card.name.toLowerCase() === normalized);
}

/** Carta que qualquer pessoa pode conseguir: ativa, não especial e que já estreou. */
export function isObtainable(card: CatalogCard | undefined): card is CatalogCard {
  return Boolean(card?.active && !card.special && isReleased(card, today()));
}

/** Cartas que saem em pacote e contam no progresso. */
export function activeCards() {
  return catalog.cards.filter(isObtainable);
}

/** Ordena do mais comum para o mais raro e, dentro da raridade, por nome. */
export function compareCards(a: CatalogCard, b: CatalogCard) {
  return a.rarityRank - b.rarityRank || a.name.localeCompare(b.name, "pt-BR");
}
