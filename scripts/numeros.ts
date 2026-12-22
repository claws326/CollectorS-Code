import { getPackNumbers } from "../src/services/historico.js";
import { readConfig, testFolder } from "../src/services/teste-fechado.js";

// npm run numeros: mostra os números do teste, sem nome nem ID de ninguém.
// O período e as contas que ficam de fora vêm de dados-do-teste/config.json, criado na primeira vez.

const config = readConfig();
const numbers = await getPackNumbers({ from: config.inicio, to: config.fim, ignore: config["contas-da-equipe"] });

if (!numbers) {
  console.log("Falta rodar supabase/migrations/011_plataforma.sql no Supabase.");
} else {
  const br = (day: string) => day.split("-").reverse().join("/");
  const of = (part: number, total: number) => (total ? `${part} de ${total} (${Math.round((part / total) * 100)}%)` : "ainda sem dados");
  const period =
    config.inicio || config.fim
      ? `${config.inicio ? `de ${br(config.inicio)}` : "do começo"} ${config.fim ? `até ${br(config.fim)}` : "até hoje"}`
      : "tudo o que está guardado (últimos 90 dias)";
  console.log(`
📊 Números do teste: ${period}

  As pessoas entendem? (primeiros 7 dias)
    Abriram a plataforma:                 ${config.convidados ? of(numbers.visitors, config.convidados) : numbers.visitors}
    Abriram o primeiro pacote:            ${config.convidados ? of(numbers.first_packs, config.convidados) : numbers.first_packs}
    Entraram e nunca abriram pacote:      ${numbers.visitors_without_pack}
    Escolheram uma carta:                 ${of(numbers.chose_target, numbers.first_packs)}
    Abriram pacote em outro dia (1 a 6):  ${of(numbers.returned_first_week, numbers.could_return_first_week)}

  As pessoas voltam? (dias 7 a 13)
    Abriram pacote na segunda semana:     ${of(numbers.returned, numbers.could_return)}

  Uso
    Pacotes abertos, dos que receberam:   ${of(numbers.packs_opened, numbers.packs_available)}
    Trocas de repetidas por carta:        ${numbers.redeemed}

  Cada pessoa só entra na conta da semana depois que essa semana termina para ela.
  No modo de teste os pacotes são livres, então a linha "dos que receberam" não vale.
`);
  if (!config.inicio && !config.fim) console.log(`  Para marcar o período do teste e tirar a equipe da conta, edite ${testFolder()}config.json\n`);
  if (config.inicio && Date.now() - Date.parse(config.inicio) > 85 * 86_400_000) {
    console.log("⚠ O histórico por pessoa some depois de 90 dias. Anote estes números agora.\n");
  }
}
process.exit(0);
