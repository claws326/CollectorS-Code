import { getMetrics } from "../src/services/historico.js";
import { isReleased } from "../src/services/estreia.js";
import { localDate } from "../src/services/time.js";
import { readConfig, testFolder } from "../src/services/teste-fechado.js";
import { readCatalog } from "./comum.js";

/** Relatório das métricas em texto. A lista e os valores de "bom" vieram do Marqueteiro e são palpites. */
export async function buildReport() {
  const config = readConfig();
  const catalog = readCatalog();
  const today = localDate(process.env.PACK_TIME_ZONE || "America/Sao_Paulo");
  const cards = catalog.cards.filter((card) => card.active && !card.special && isReleased(card, today));
  const m = await getMetrics({
    from: config.inicio,
    to: config.fim,
    ignore: config["contas-da-equipe"],
    goal: catalog.pointsPerCard,
    cards: cards.map((card) => card.id),
  });
  if (!m) throw new Error("Falta rodar supabase/migrations/011_plataforma.sql no Supabase.");

  const n = (name: string) => m.counters[name] ?? 0;
  const line = (label: string, value: string | number, goal = "") => `  ${label.padEnd(50)}${String(value).padEnd(20)}${goal && `bom: ${goal}`}`.trimEnd();
  const of = (part: number, total: number) => (total ? `${part} de ${total} (${Math.round((part / total) * 100)}%)` : "ainda sem dados");
  const middle = (value: number | null, unit: string) => (value === null ? "ainda sem dados" : `${Number(value.toFixed(1))} ${unit}`);
  // Grupo pequeno não aparece com número exato, para não dar para adivinhar quem é.
  const few = (value: number) => (value === 0 ? "0" : value < 5 ? "menos de 5" : String(value));
  const split = (options: [string, number][]) => options.map(([name, total]) => `${name} ${few(total)}`).join(", ");
  const byCard = (totals: Record<string, number>) => {
    const top = cards
      .map((card) => [card.name, totals[card.id] ?? 0] as [string, number])
      .filter(([, total]) => total > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
    // Quem tem menos de 5 aparece em ordem alfabética, sem revelar a ordem.
    const small = top.filter(([, total]) => total < 5).sort((a, b) => a[0].localeCompare(b[0]));
    return top.length ? split([...top.filter(([, total]) => total >= 5), ...small]) : "ainda sem dados";
  };
  const chosen = Object.fromEntries(Object.entries(m.counters).filter(([name]) => name.startsWith("escolheu:")).map(([name, total]) => [name.slice(9), total]));
  const br = (day: string) => day.split("-").reverse().join("/");
  const period =
    config.inicio || config.fim
      ? `${config.inicio ? `de ${br(config.inicio)}` : "do começo"} ${config.fim ? `até ${br(config.fim)}` : "até hoje"}`
      : "tudo o que está guardado (histórico de até 90 dias)";

  return [
    "",
    `MÉTRICAS DA COLLECTORS: ${period}`,
    "",
    "AS 5 PRINCIPAIS",
    line("1. Abriram um pacote, de quem abriu o app", of(m.visitorsWithPack, m.visitors), "80% ou mais"),
    line("2. Escolheram uma carta para buscar", of(m.chose, m.firstPacks), "50% ou mais"),
    line("3. Pacote em outro dia da primeira semana", of(m.week1, m.week1Of), "40% ou mais"),
    line("4. Voltaram na segunda semana", of(m.week2, m.week2Of), "25% ou mais"),
    line("5. Pacotes que deram erro", of(n("pacote_erro"), n("pacote_tentativa")), "menos de 1%"),
    ...(config.convidados ? [line("   Convidados que abriram o app", of(m.visitors, config.convidados))] : []),
    "",
    "CHEGADA",
    line("6. Primeiro pacote no dia em que abriu o app", of(m.firstPackSameDay, m.firstPacksVisited), "75%"),
    line("7. Escolheram a carta já no primeiro dia", of(m.choseSameDay, m.firstPacks), "40%"),
    line("8. Entradas", split([["Discord", n("entrada_discord")], ["página", n("entrada_pagina")]])),
    "",
    "VOLTA",
    line("9. Pessoas ativas por semana (a última é a atual)", m.activeByWeek.join(", ") || "ainda sem dados"),
    line("10. Dias ativos por semana, pessoa do meio", middle(m.daysPerWeek, "dias"), "2"),
    line("11. Dias no app sem abrir pacote", of(m.visitDaysNoPack, m.visitDays), "20%"),
    line("12. Voltaram na quarta semana", of(m.week4, m.week4Of), "15%"),
    line("13. Voltaram depois de 7 dias ou mais fora", of(m.cameBack, m.wasAway), "20%"),
    "",
    "PACOTES",
    line("14. Abertos, dos que receberam", of(m.packsOpened, m.packsReceived), "50%"),
    line("15. Pessoas com 7 pacotes parados", of(m.fullStock, m.players), "menos de 30%"),
    line("16. Cartas repetidas, de todas as que saíram", of(n("cartas_repetidas"), n("cartas_novas") + n("cartas_repetidas")), "menos de 50%"),
    line("17. Onde abriram", split([["comando", n("pacote_comando")], ["app", n("pacote_app")]])),
    "",
    "COLEÇÃO",
    line("18. Barras cheias que viraram carta", of(m.redeemed, m.redeemed + m.fullBars), "80%"),
    line("19. Dias até a primeira troca, pessoa do meio", middle(m.daysToRedeem, "dias"), "até 14"),
    line("20. Cartas que a pessoa do meio tem", m.medianCards === null ? "ainda sem dados" : `${m.medianCards} de ${cards.length}`),
    line("21. Completaram uma coleção", of(m.finished, m.players), "30% em 30 dias"),
    line("22. Dias até completar, pessoa do meio", middle(m.daysToFinish, "dias"), "14 a 30"),
    line("23. Voltaram depois de completar", of(m.backAfterFinish, m.finished), "40%"),
    line("24. Mais escolhidas na barra", byCard(chosen)),
    "",
    "GOSTO E PERFIL",
    line("25. Mais favoritadas", byCard(m.favorites)),
    line("26. Mudaram banner ou foto", of(m.changedLook, m.players), "30%"),
    line("27. Têm carta no mostruário", of(m.showcase, m.players), "40%"),
    line("28. Usam o título que ganharam", of(m.usesTitle, m.finished), "50%"),
    line("29. Arrumaram um álbum", of(m.arrangedAlbum, m.players), "20%"),
    line("30. Abriram o perfil para todos", of(m.publicProfile, m.players)),
    line("31. Visitas a perfis de outras pessoas", n("visita_perfil")),
    "",
    "QUALIDADE E ALCANCE",
    line("32. Falhas ao abrir o app", of(n("app_erro"), n("app_tentativa")), "menos de 2%"),
    line("33. Aparelho", split([["celular", n("aparelho_celular")], ["computador", n("aparelho_computador")]])),
    line("34. Idioma", split([["português", n("idioma_pt")], ["inglês", n("idioma_en")]])),
    line("35. Pularam a cena de coleção completa", of(n("cena_pulada"), n("cena_vista")), "menos de 30%"),
    line("36. Apagaram os próprios dados", few(n("dados_apagados"))),
    "",
    "Os valores de \"bom\" são palpites. Com poucas pessoas, uma diferença pequena é só acaso.",
    "Cada pessoa só entra na conta de uma semana depois que ela termina.",
    "Com npm run start:teste os pacotes são livres: volta, repetidas, dias até completar e a linha 14 não valem.",
    "Para medir de verdade, use npm run start:colaboradores ou npm start.",
    "As linhas 5, 8, 16, 17, 24 e 31 a 36 são contadores sem ID: incluem também a equipe.",
    ...(config.inicio || config.fim ? [] : [`Para marcar o período do teste e tirar a equipe da conta, edite ${testFolder()}config.json`]),
    ...(config.inicio && Date.now() - Date.parse(config.inicio) > 85 * 86_400_000 ? ["⚠ O histórico por pessoa some depois de 90 dias. Guarde estes números agora."] : []),
    "",
  ].join("\n");
}
