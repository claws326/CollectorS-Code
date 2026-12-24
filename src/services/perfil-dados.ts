import { parseBackground } from "./backgrounds.js";
import { readLook, storeLook, type Look } from "./pecas.js";

// O fundo da página e a descrição do perfil ficam guardados na coluna "look" do banco, junto das peças.
// Assim não precisam de migração, e o zerar e o restaurar do teste já cuidam deles.
// Fica separado de profile.ts (que usa o banco) para poder ser testado sem banco.

const pageKey = "fundo-pagina";
// Caracteres de controle e invisíveis (inclusive os que invertem a direção do texto). O que junta emojis fica.
const invisible = /[\p{Cc}\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u2028\u2029]+/gu;
const bioKey = "descricao";

/** Tamanho máximo da descrição do perfil, em caracteres. */
export const bioMax = 100;

export type StoredLook = { look: Look; pageBackground: string | null; bio: string | null };

/** Lê a coluna look: as peças, o fundo da página e a descrição. O que estiver inválido volta ao padrão. */
export function readStored(raw: unknown): StoredLook {
  const saved = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  let pageBackground: string | null = null;
  try {
    pageBackground = parseBackground(saved[pageKey]);
  } catch {
    // Fundo que saiu da lista: volta ao padrão.
  }
  const bio = typeof saved[bioKey] === "string" ? cleanBio(saved[bioKey]) : null;
  return { look: readLook(saved), pageBackground, bio: bio || null };
}

/** O que vai para a coluna look. */
export function toStored({ look, pageBackground, bio }: StoredLook) {
  return { ...storeLook(look), [pageKey]: pageBackground, [bioKey]: bio };
}

/** Uma linha só, sem caracteres invisíveis, cortada no limite. */
export function cleanBio(text: string) {
  return [...text.replace(invisible, " ").replace(/\s+/g, " ").trim()].slice(0, bioMax).join("").trim();
}

/** Descrição enviada pela página. null = apagar. Lança se não for texto ou passar do limite. */
export function parseBio(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new Error("INVALID_BIO");
  const clean = value.replace(invisible, " ").replace(/\s+/g, " ").trim();
  if ([...clean].length > bioMax) throw new Error("INVALID_BIO");
  return clean || null;
}

/**
 * Texto da busca de perfis: aceita o nome, o @usuário ou a menção do Discord (<@123>).
 * O @ do começo sai, porque o nome de usuário é guardado sem ele.
 */
export function searchTerm(query: string) {
  return query.trim().replace(/^<@!?(\d{1,20})>$/, "$1").replace(/^@+/, "").trim().slice(0, 32);
}

/**
 * Algum destes nomes contém o texto buscado? (sem diferença de maiúscula, como a search_players)
 * Serve para a busca achar a própria pessoa pelo nome do Discord, mesmo com o perfil fechado.
 */
export function nameMatches(query: string, names: (string | null | undefined)[]) {
  const term = searchTerm(query).toLowerCase();
  return term.length >= 2 && names.some((name) => !!name && name.toLowerCase().includes(term));
}
