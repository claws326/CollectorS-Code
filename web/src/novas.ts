// Marca "Nova" no inventory: cartas que chegaram e ainda não foram abertas no detalhe.
// Fica guardada só neste aparelho, em uma lista por pessoa. Sem armazenamento, vale até fechar o app.

const keyOf = (userId: string) => `sonaria.abertas.${userId}`;
let key = "";
let opened = new Set<string>();

function save() {
  try {
    localStorage.setItem(key, JSON.stringify([...opened]));
  } catch {
    // Sem armazenamento (janela privada ou dentro do Discord): a lista vive só em memória.
  }
}

/** Lê a lista da pessoa. ids: as cartas que ela tem agora. */
export function loadOpened(userId: string, ids: string[]) {
  let saved: unknown = null;
  if (key === keyOf(userId)) saved = [...opened];
  else {
    key = keyOf(userId);
    try {
      saved = JSON.parse(localStorage.getItem(key) ?? "null");
    } catch {
      // Lista ilegível: começa de novo, abaixo.
    }
  }
  // Primeira vez neste aparelho: o que a pessoa já tem conta como visto.
  const list = Array.isArray(saved) ? saved : ids;
  // Carta que a pessoa não tem mais sai da lista: se ela voltar, volta como nova.
  opened = new Set(list.filter((id): id is string => ids.includes(id as string)));
  save();
}

export const isNew = (cardId: string) => !opened.has(cardId);

/** Marca como aberta. Devolve true se ela era nova. */
export function markOpened(cardId: string) {
  if (opened.has(cardId)) return false;
  opened.add(cardId);
  save();
  return true;
}

/** Quem apaga os dados apaga também esta lista. */
export function forgetOpened() {
  try {
    localStorage.removeItem(key);
  } catch {
    // Nada guardado.
  }
  key = "";
  opened = new Set();
}
