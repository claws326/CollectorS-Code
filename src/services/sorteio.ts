import type { ParsedCard, Rarity } from "./catalog-schema.js";

// Sorteio das cartas do pacote. Fica separado do banco e do catálogo para poder ser testado
// sozinho (testes/sorteio.test.ts).
//
// 1. Sorteia a raridade, pela chance dela em catalog/cards.json ("chance").
// 2. Sorteia uma carta dessa raridade; as que a pessoa ainda não tem saem mais fácil.
// Uma carta nunca sai duas vezes no mesmo pacote.

/** Dentro da raridade, uma carta que a pessoa não tem vale por 3 das que ela já tem. */
export const newCardWeight = 3;

type DrawCard = Pick<ParsedCard, "id" | "rarity">;
type DrawRarity = Pick<Rarity, "id" | "chance">;

/** Escolhe um item pelo peso. `random` devolve um número de 0 a 1 (sem chegar a 1). */
function pickWeighted<T>(items: T[], weightOf: (item: T) => number, random: () => number): T {
  const total = items.reduce((sum, item) => sum + weightOf(item), 0);
  let left = random() * total;
  for (const item of items) {
    left -= weightOf(item);
    if (left < 0) return item;
  }
  return items[items.length - 1]!;
}

/** Chance de cada raridade, em %, só entre as que têm alguma carta. A soma dá 100. */
export function rarityChances(rarities: DrawRarity[], cards: DrawCard[]): Map<string, number> {
  const withCards = rarities.filter((rarity) => cards.some((card) => card.rarity === rarity.id));
  // Se só sobraram raridades com chance 0, todas valem igual (senão o pacote não abriria).
  const total = withCards.reduce((sum, rarity) => sum + rarity.chance, 0);
  return new Map(withCards.map((rarity) => [rarity.id, total ? (rarity.chance / total) * 100 : 100 / withCards.length]));
}

export function drawPack<T extends DrawCard>(options: {
  cards: T[];
  rarities: DrawRarity[];
  owned: ReadonlySet<string> | ReadonlyMap<string, unknown>;
  count: number;
  random?: () => number;
}): T[] {
  const { rarities, owned, count, random = Math.random } = options;
  const pool = [...options.cards];
  const picked: T[] = [];
  while (picked.length < count && pool.length) {
    const rarity = pickWeighted([...rarityChances(rarities, pool)], ([, chance]) => chance, random)[0];
    const card = pickWeighted(
      pool.filter((entry) => entry.rarity === rarity),
      (entry) => (owned.has(entry.id) ? 1 : newCardWeight),
      random,
    );
    picked.push(card);
    pool.splice(pool.indexOf(card), 1);
  }
  return picked;
}
