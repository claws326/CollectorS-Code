import { getPackNumbers } from "../src/services/historico.js";

// npm run numeros: mostra os números do jogo nos últimos 90 dias, sem dados de ninguém.

const numbers = await getPackNumbers();
if (!numbers) {
  console.log("Falta rodar supabase/migrations/011_plataforma.sql no Supabase.");
} else {
  const percent = (part: number, total: number) => (total ? `${Math.round((part / total) * 100)}%` : "sem dados ainda");
  console.log(`
📊 Últimos 90 dias

  Pessoas que abriram a plataforma:      ${numbers.visitors}
  Abriram e nunca abriram um pacote:     ${numbers.visitors_without_pack}
  Pessoas que abriram o primeiro pacote: ${numbers.first_packs}
  Voltaram na primeira semana:           ${numbers.returned_first_week} de ${numbers.could_return_first_week} (${percent(numbers.returned_first_week, numbers.could_return_first_week)})
  Voltaram na segunda semana:            ${numbers.returned} de ${numbers.could_return} (${percent(numbers.returned, numbers.could_return)})
  Pacotes abertos, dos que podiam abrir: ${numbers.packs_opened} de ${numbers.packs_available} (${percent(numbers.packs_opened, numbers.packs_available)})
  Pessoas que escolheram uma carta:      ${numbers.chose_target}
  Trocas de pontos por carta:            ${numbers.redeemed}
`);
}
process.exit(0);
