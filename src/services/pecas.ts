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
  { kind: "moldura", id: "primeiro-teste", name: "Primeiro Teste", nameEn: "First Test", reward: testReward.id },

  { kind: "estampa", id: "bolinhas", name: "Bolinhas", nameEn: "Dots" },
  { kind: "estampa", id: "listras", name: "Listras", nameEn: "Stripes" },
  { kind: "estampa", id: "ondas", name: "Ondas", nameEn: "Waves" },
  { kind: "estampa", id: "pegadas", name: "Pegadas", nameEn: "Footprints" },
  { kind: "estampa", id: "garras", name: "Garras", nameEn: "Claws" },
  { kind: "estampa", id: "estrelas", name: "Estrelas", nameEn: "Stars" },
  { kind: "estampa", id: "lascas", name: "Lascas", nameEn: "Shards", cards: 5 },

  { kind: "disposicao", id: "uma", name: "Uma carta", nameEn: "One card" },
  { kind: "disposicao", id: "lado", name: "Lado a lado", nameEn: "Side by side" },
  { kind: "disposicao", id: "podio", name: "Pódio", nameEn: "Podium" },
];

/**
 * Onde cada peça vai. "estampa" é a do banner e "estampa-display" a do Display: podem ser iguais ou diferentes.
 */
export const lookKeys = [...pieceKinds, "estampa-display"] as const;
export type LookKey = (typeof lookKeys)[number];
export const kindOfKey = (key: LookKey): PieceKind => (key === "estampa-display" ? "estampa" : key);

/**
 * Escolhas da pessoa. null = padrão (círculo, sem cor, sem moldura, sem estampa, pódio).
 * "destaque" aceita também uma cor livre ("#rrggbb", do seletor RGB).
 */
export type Look = Record<LookKey, string | null>;
export const defaultLook: Look = { forma: null, destaque: null, moldura: null, estampa: null, disposicao: null, "estampa-display": null };

/** Cor livre de destaque, escolhida no seletor RGB. Não é uma peça: é livre para todos. */
export const accentColorPattern = /^#[0-9a-fA-F]{6}$/;

export function findPiece(kind: PieceKind, id: unknown) {
  return pieces.find((piece) => piece.kind === kind && piece.id === id);
}

/** Cor de destaque de verdade: a da peça ou a cor livre. null = sem destaque. */
export function accentColor(look: Pick<Look, "destaque">) {
  if (typeof look.destaque === "string" && accentColorPattern.test(look.destaque)) return look.destaque.toLowerCase();
  return findPiece("destaque", look.destaque)?.color ?? null;
}

/** Valor de uma escolha: a peça, ou a cor livre no destaque. undefined = inválido. */
export function readChoice(key: LookKey, value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (key === "destaque" && typeof value === "string" && accentColorPattern.test(value)) return value.toLowerCase();
  return findPiece(kindOfKey(key), value)?.id;
}

/** Guardado no banco no lugar de null, para "Display sem estampa" não virar "igual ao banner". */
export const noPattern = "nenhuma";

/** Lê o que está salvo. Peça que não existe mais volta ao padrão, sem erro. */
export function readLook(raw: unknown): Look {
  const saved = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const look = Object.fromEntries(pieceKinds.map((kind) => [kind, readChoice(kind, saved[kind]) ?? null])) as Look;
  // Perfis de antes da estampa separada: o Display continua com a mesma estampa do banner.
  const display = "estampa-display" in saved ? saved["estampa-display"] : saved.estampa;
  look["estampa-display"] = display === noPattern ? null : (readChoice("estampa-display", display) ?? null);
  return look;
}

/** Como as peças vão para o banco (coluna look). */
export function storeLook(look: Look): Record<string, string | null> {
  return { ...look, "estampa-display": look["estampa-display"] ?? noPattern };
}

export function canUsePiece(piece: Piece, has: { cards: number; rewards: { has(id: string): boolean } }) {
  return (!piece.cards || has.cards >= piece.cards) && (!piece.reward || has.rewards.has(piece.reward));
}

/** Peças que se perdem ao zerar o teste, porque foram ganhas com cartas. A do primeiro teste fica. */
export const earnedPieces = pieces.filter((piece) => piece.cards || (piece.reward && piece.reward !== testReward.id)).map((piece) => piece.id);
