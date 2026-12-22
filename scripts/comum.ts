import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { parseCatalog } from "../src/services/catalog-schema.js";

/** Catálogo inteiro, com as cartas de teste. */
export const readCatalog = () =>
  parseCatalog(JSON.parse(readFileSync(new URL("../catalog/cards.json", import.meta.url), "utf-8")), { includeTest: true });

/**
 * A opção foi escrita no comando? O PowerShell às vezes engole o "--" que separa as opções, e o npm fica com
 * elas. Nesse caso, elas chegam por npm_config_<nome>.
 */
export function hasFlag(name: string) {
  const viaNpm = process.env[`npm_config_${name.replaceAll("-", "_")}`];
  return process.argv.includes(`--${name}`) || (viaNpm !== undefined && viaNpm !== "" && viaNpm !== "false");
}

/** Pede para digitar exatamente o texto. Qualquer outra coisa cancela. */
export async function confirmTyping(text: string) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await terminal.question(`Para confirmar, digite exatamente: ${text}\n> `);
  terminal.close();
  return answer.trim() === text;
}

/** Mostra o erro em uma linha simples e encerra. */
export function stop(message: string): never {
  console.error(`✖ ${message}`);
  process.exit(1);
}
