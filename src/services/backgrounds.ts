// Fundos prontos da plataforma (banner, foto, mostruário e álbuns).
// O visual de cada um fica em web/src/backgrounds.css, na classe .bg--<id>.
// Ao criar um fundo novo, adicione aqui (id, nome em pt e en, cor principal) e lá (o visual).
// A cor principal é usada no Discord (cor da lateral do /perfil).

export const backgroundPresets = [
  { id: "aurora", name: "Aurora", nameEn: "Aurora", color: "#4fd1c5" },
  { id: "nebulosa", name: "Nebulosa", nameEn: "Nebula", color: "#8b5cf6" },
  { id: "por-do-sol", name: "Pôr do sol", nameEn: "Sunset", color: "#ff7a59" },
  { id: "oceano", name: "Oceano", nameEn: "Ocean", color: "#1e88e5" },
  { id: "floresta", name: "Floresta", nameEn: "Forest", color: "#2e7d32" },
  { id: "brasa", name: "Brasa", nameEn: "Ember", color: "#e65100" },
  { id: "sakura", name: "Sakura", nameEn: "Sakura", color: "#f48fb1" },
  { id: "dourado", name: "Dourado", nameEn: "Golden", color: "#d4af37" },
  { id: "meia-noite", name: "Meia-noite", nameEn: "Midnight", color: "#283593" },
  { id: "cristal", name: "Cristal", nameEn: "Crystal", color: "#81d4fa" },
  { id: "doce", name: "Doce", nameEn: "Candy", color: "#ff9ecf" },
  { id: "tempestade", name: "Tempestade", nameEn: "Storm", color: "#546e7a" },
  // Prêmios (src/services/itens.ts): só quem ganhou usa. O id começa com "premio-".
  { id: "premio-lua-vermelha", name: "Lua Vermelha", nameEn: "Red Moon", color: "#b3202a" },
  { id: "premio-mare-alta", name: "Maré Alta", nameEn: "High Tide", color: "#0f766e" },
] as const;

export type BackgroundPreset = (typeof backgroundPresets)[number];

const presetIds = new Set<string>(backgroundPresets.map((preset) => preset.id));
const colorPattern = /^#[0-9a-fA-F]{6}$/;

/**
 * Valor de fundo: "#rrggbb" (cor do seletor RGB) ou "preset:<id>" (fundo pronto).
 * Devolve o valor normalizado, null para "padrão", ou lança se for inválido.
 */
export function parseBackground(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") throw new Error("INVALID_BACKGROUND");
  if (colorPattern.test(value)) return value.toLowerCase();
  if (value.startsWith("preset:") && presetIds.has(value.slice("preset:".length))) return value;
  throw new Error("INVALID_BACKGROUND");
}

/** Cor principal de um fundo (para o Discord). */
export function backgroundColor(value: string | null, fallback: string) {
  if (!value) return fallback;
  if (value.startsWith("#")) return value;
  return backgroundPresets.find((preset) => `preset:${preset.id}` === value)?.color ?? fallback;
}
