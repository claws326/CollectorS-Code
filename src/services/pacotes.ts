// Pacotes guardados: 1 por dia, até 7. Mesma conta da função packs_ready, no banco, que é quem decide;
// aqui ela serve para a tela. Sem banco, para poder ser testada (testes/pacotes.test.ts).

export const maxStoredPacks = 7;

type PackRow = { last_pack_day: string | null; pack_stock?: number | null; stock_day?: string | null };

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

/** Quantos pacotes a pessoa pode abrir em `today` (AAAA-MM-DD). row = null: conta nova. */
export function packsReady(row: PackRow | null, today: string) {
  if (row?.stock_day) {
    return Math.min(maxStoredPacks, (row.pack_stock ?? 0) + Math.max(0, dayNumber(today) - dayNumber(row.stock_day)));
  }
  if (row?.last_pack_day) return Math.min(maxStoredPacks, Math.max(0, dayNumber(today) - dayNumber(row.last_pack_day)));
  return 1;
}
