import { buildReport } from "./relatorio.js";
import { stop } from "./comum.js";

// npm run numeros: mostra as métricas do app, sem nome nem ID de ninguém.
// O período e as contas que ficam de fora vêm de dados-do-teste/config.json, criado na primeira vez.

console.log(await buildReport().catch((error: Error) => stop(error.message)));
process.exit(0);
