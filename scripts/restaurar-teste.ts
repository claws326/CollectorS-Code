import { basename } from "node:path";
import { env } from "../src/env.js";
import { restoreCollections } from "../src/services/cartas-especiais.js";
import { localDate } from "../src/services/time.js";
import { withReadyPacks } from "../src/services/pacotes.js";
import { listBackups, readBackup } from "../src/services/teste-fechado.js";
import { confirmTyping, hasFlag, stop } from "./comum.js";

// npm run teste:restaurar                         só mostra o que voltaria, da cópia mais nova
// npm run teste:restaurar -- copia-....json       escolhe outra cópia
// npm run teste:restaurar -- --restaurar          pede a confirmação digitada e restaura
// Desfaz o npm run teste:zerar. Nunca tira nada: junta a cópia com o que existe hoje.
// Rode com o bot parado.

const copies = listBackups();
if (!copies.length) stop("Não há nenhuma cópia na pasta dados-do-teste.");
const wanted = process.argv.slice(2).find((argument) => !argument.startsWith("--"));
const name = wanted ? basename(wanted) : copies.at(-1)!;
if (!copies.includes(name)) stop(`Não achei ${name}. Cópias que existem:\n  ${copies.join("\n  ")}`);

const environment = new URL(env.SUPABASE_URL).hostname.split(".")[0]!;
const backup = (() => {
  try {
    return readBackup(name);
  } catch (error) {
    return stop((error as Error).message);
  }
})();
if (backup.banco !== environment) stop(`Esta cópia é de outro banco (${backup.banco}). Nada foi mudado.`);
if (backup.apagarAte < new Date().toISOString().slice(0, 10)) stop(`Esta cópia passou do prazo de 30 dias. Apague o arquivo. Nada foi mudado.`);

backup.tabelas.user_daily_pack = withReadyPacks(backup.tabelas.user_daily_pack ?? [], localDate(env.PACK_TIME_ZONE, new Date(backup.criadaEm)));

const failed = (error: Error) => stop(`Nada foi mudado. (${error.message})`);
const counts = await restoreCollections(backup.tabelas, false).catch(failed);
console.log(`
Banco: ${environment}
Cópia: ${name}
Voltariam: ${counts.cards} carta(s) de ${counts.people} pessoa(s), com pontos, pacotes, prêmios, favoritos, mostruário e histórico.
Ninguém perde nada: se a pessoa ganhou mais depois de zerar, fica o maior número.
${counts.skipped ? `Ficam de fora ${counts.skipped} pessoa(s) que apagaram os dados depois da cópia.\n` : ""}`);

if (!hasFlag("restaurar")) {
  console.log("Nada foi mudado. Para restaurar: npm run teste:restaurar -- --restaurar");
  process.exit(0);
}
console.log("Pare o bot antes de continuar.\n");
if (!(await confirmTyping(`RESTAURAR ${environment}`))) stop("A confirmação não bate. Nada foi mudado.");
await restoreCollections(backup.tabelas, true).catch(failed);
console.log("✓ Coleções restauradas. A cópia continua na pasta: apague quando não precisar mais.");
process.exit(0);
