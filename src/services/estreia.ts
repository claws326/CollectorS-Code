import { localDate } from "./time.js";

// Data de estreia das cartas ("release" no catálogo). Antes do dia, a carta não existe para ninguém: não sai em
// pacote, não conta em coleção nem prêmio, e o servidor não envia o nome nem a imagem dela.
// Vira à meia-noite no fuso PACK_TIME_ZONE, sem reiniciar o bot.

type Releasable = { release?: string };

/** today: AAAA-MM-DD. Neste formato, comparar os textos é comparar as datas. */
export const isReleased = (card: Releasable, today: string) => !card.release || card.release <= today;

/** Dia da próxima estreia, ou null se não há nenhuma marcada. */
export function nextRelease(cards: Releasable[], today: string) {
  return cards.map((card) => card.release).filter((day): day is string => Boolean(day && day > today)).sort()[0] ?? null;
}

let cached = { at: 0, zone: "", day: "" };

/** Dia de hoje no fuso, calculado no máximo uma vez por segundo (a pergunta se repete para cada carta). */
export function todayIn(timeZone: string) {
  const now = Date.now();
  if (cached.zone !== timeZone || Math.abs(now - cached.at) >= 1000) cached = { at: now, zone: timeZone, day: localDate(timeZone, new Date(now)) };
  return cached.day;
}
