// Peças para personalizar o perfil. O visual de cada uma fica em web/src/pecas.css.
// Para criar uma peça: adicione aqui (id e nomes em pt e en) e lá (o visual).
// Nada que é livre deve passar a ser bloqueado: item ganho é um extra, nunca o básico.

export const pieceKinds = ["forma", "destaque", "moldura", "estampa", "disposicao"] as const;
export type PieceKind = (typeof pieceKinds)[number];

export type Piece = {
  kind: PieceKind;
  id: string;
  name: string;
  nameEn: string;
  /** Cor (só em "destaque"). */
  color?: string;
  /** Libera com esta quantidade de cartas diferentes (as especiais não contam). */
  cards?: number;
  /** Libera com uma carta de cada raridade que tenha carta ativa (as especiais não contam). */
  everyRarity?: boolean;
  /** Libera com este prêmio (user_rewards). */
  reward?: string;
};

/**
 * Prêmio de quem participou do primeiro teste: a moldura "Primeiro Teste" e este título. Igual para todos.
 * Entra junto com a carta especial (npm run carta:entregar) e não some ao zerar. Nomes provisórios.
 */
export const testReward = { id: "teste:primeiro", name: "Do primeiro teste", nameEn: "From the First Test" } as const;

export const pieces: readonly Piece[] = [
  { kind: "forma", id: "circulo", name: "Círculo", nameEn: "Circle" },
  { kind: "forma", id: "quadrado", name: "Quadrado", nameEn: "Square" },
  { kind: "forma", id: "hexagono", name: "Hexágono", nameEn: "Hexagon" },

  { kind: "destaque", id: "turquesa", name: "Turquesa", nameEn: "Teal", color: "#1fb8a6" },
  { kind: "destaque", id: "azul", name: "Azul", nameEn: "Blue", color: "#3b82f6" },
  { kind: "destaque", id: "violeta", name: "Violeta", nameEn: "Violet", color: "#8b5cf6" },
  { kind: "destaque", id: "rosa", name: "Rosa", nameEn: "Pink", color: "#ec4899" },
  { kind: "destaque", id: "vermelho", name: "Vermelho", nameEn: "Red", color: "#e5484d" },
  { kind: "destaque", id: "laranja", name: "Laranja", nameEn: "Orange", color: "#f07c1f" },
  { kind: "destaque", id: "amarelo", name: "Amarelo", nameEn: "Yellow", color: "#d9a514" },
  { kind: "destaque", id: "verde", name: "Verde", nameEn: "Green", color: "#2fa35a" },

  { kind: "moldura", id: "lisa", name: "Lisa", nameEn: "Plain" },
  { kind: "moldura", id: "dupla", name: "Dupla", nameEn: "Double" },
  { kind: "moldura", id: "pontilhada", name: "Pontilhada", nameEn: "Dotted" },
  { kind: "moldura", id: "tracejada", name: "Tracejada", nameEn: "Dashed" },
  { kind: "moldura", id: "degrade", name: "Degradê", nameEn: "Gradient" },
  { kind: "moldura", id: "brilho", name: "Brilho", nameEn: "Glow" },
  { kind: "moldura", id: "escamas", name: "Escamas", nameEn: "Scales", reward: "item:escamas" },
  { kind: "moldura", id: "cinco-cores", name: "Cinco Cores", nameEn: "Five Colors", everyRarity: true },
  { kind: "moldura", id: "primeiro-teste", name: "Primeiro Teste", nameEn: "First Test", reward: testReward.id },

  { kind: "estampa", id: "bolinhas", name: "Bolinhas", nameEn: "Dots" },
  { kind: "estampa", id: "listras", name: "Listras", nameEn: "Stripes" },
  { kind: "estampa", id: "ondas", name: "Ondas", nameEn: "Waves" },
  { kind: "estampa", id: "pegadas", name: "Pegadas", nameEn: "Footprints" },
  { kind: "estampa", id: "garras", name: "Garras", nameEn: "Claws" },
  { kind: "estampa", id: "estrelas", name: "Estrelas", nameEn: "Stars" },
  { kind: "estampa", id: "lascas", name: "Lascas", nameEn: "Shards", cards: 5 },
  { kind: "estampa", id: "constelacao", name: "Constelação", nameEn: "Constellation", cards: 8 },

  { kind: "disposicao", id: "uma", name: "Uma carta", nameEn: "One card" },
  { kind: "disposicao", id: "lado", name: "Lado a lado", nameEn: "Side by side" },
  { kind: "disposicao", id: "podio", name: "Pódio", nameEn: "Podium" },
];

/** Escolhas da pessoa. null = padrão (círculo, sem cor, sem moldura, sem estampa, pódio). */
export type Look = Record<PieceKind, string | null>;
export const defaultLook: Look = { forma: null, destaque: null, moldura: null, estampa: null, disposicao: null };

export function findPiece(kind: PieceKind, id: unknown) {
  return pieces.find((piece) => piece.kind === kind && piece.id === id);
}

/** Lê o que está salvo. Peça que não existe mais volta ao padrão, sem erro. */
export function readLook(raw: unknown): Look {
  const saved = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(pieceKinds.map((kind) => [kind, findPiece(kind, saved[kind])?.id ?? null])) as Look;
}

export function canUsePiece(piece: Piece, has: { cards: number; everyRarity: boolean; rewards: { has(id: string): boolean } }) {
  return (!piece.cards || has.cards >= piece.cards) && (!piece.everyRarity || has.everyRarity) && (!piece.reward || has.rewards.has(piece.reward));
}

/** Peças que se perdem ao zerar o teste, porque foram ganhas com cartas. A do primeiro teste fica. */
export const earnedPieces = pieces.filter((piece) => piece.cards || piece.everyRarity || (piece.reward && piece.reward !== testReward.id)).map((piece) => piece.id);
