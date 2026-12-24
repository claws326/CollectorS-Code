// Regras do npm run conferir: a partir do que foi encontrado, diz o que falta e em que ordem.
// Fica separado do comando para poder ser testado sem banco (testes/passos.test.ts).

export type State = {
  /** Bot ligado neste computador. */
  running: boolean;
  /** Tabela que falta, das que existem desde antes da 010 (null = todas existem). */
  missingTable: string | null;
  /** Coleções, favoritos, mostruários ou álbuns ainda com a identificação antiga (exemplo-*). */
  oldIds: number;
  migration11: "falta" | "antiga" | "atual";
  /** 012: lista de perfis abertos embaixo da busca do site. */
  migration12: "falta" | "atual";
  /** 013: trocas com confirmação dos dois lados e espera de 5 segundos. */
  migration13: "falta" | "atual";
  /** null = o bucket ainda não existe. */
  bucket: "privado" | "publico" | null;
  /** Cartas ativas sem a imagem pronta no Supabase. */
  missingImages: string[];
  /** Imagem das cartas de teste. */
  testArt: "neutra" | "de teste" | "misturada" | "sem cartas de teste";
  build: "falta" | "antiga" | "atual";
};

export type Line = { ok: boolean; text: string };
export type Step = { run: string; why: string; stopBot?: boolean };

const olderMigrations: Record<string, string> = {
  user_daily_pack: "004 a 006",
  user_favorites: "007_favoritos_e_albuns.sql",
  user_albums: "007_favoritos_e_albuns.sql",
  user_profiles: "008_perfil.sql",
};

/** O que está pronto e o que não está, em frases. */
export function describe(state: State): Line[] {
  const art = {
    neutra: "As cartas de teste estão com o desenho neutro (serve para o teste com colaboradores).",
    "de teste": "As cartas de teste estão com a imagem de teste: use só para você. Para mostrar a artistas, veja o fim desta lista.",
    misturada: "Só uma parte das cartas de teste está com o desenho neutro.",
    "sem cartas de teste": "Não há cartas de teste no catálogo.",
  }[state.testArt];
  return [
    state.missingTable
      ? { ok: false, text: `Banco: falta a tabela ${state.missingTable}.` }
      : { ok: true, text: "Banco: as tabelas de base existem." },
    ...(state.missingTable
      ? []
      : [
          state.oldIds
            ? { ok: false, text: `Banco: a 010 ainda não foi rodada (${state.oldIds} registro(s) com a identificação antiga das cartas).` }
            : { ok: true, text: "Banco: a 010 está em dia." },
          {
            falta: { ok: false, text: "Banco: a 011 ainda não foi rodada." },
            antiga: { ok: false, text: "Banco: a 011 foi rodada, mas numa versão anterior." },
            atual: { ok: true, text: "Banco: a 011 está na versão atual." },
          }[state.migration11],
          state.migration12 === "atual"
            ? { ok: true, text: "Banco: a 012 (lista de perfis) foi rodada." }
            : { ok: false, text: "Banco: a 012 (lista de perfis) ainda não foi rodada." },
          state.migration13 === "atual"
            ? { ok: true, text: "Banco: a 013 (confirmação das trocas) foi rodada." }
            : { ok: false, text: "Banco: a 013 (confirmação das trocas) ainda não foi rodada." },
        ]),
    state.bucket === null
      ? { ok: false, text: "Imagens: a pasta das cartas ainda não existe no Supabase." }
      : state.bucket === "publico"
        ? { ok: false, text: "Imagens: a pasta das cartas está ABERTA no Supabase. Qualquer pessoa com o endereço vê as artes." }
        : { ok: true, text: "Imagens: a pasta das cartas está fechada no Supabase." },
    ...(state.bucket === null
      ? []
      : [
          state.missingImages.length
            ? { ok: false, text: `Imagens: faltam as de ${state.missingImages.join(", ")}.` }
            : { ok: true, text: "Imagens: todas as cartas ativas têm imagem no Supabase." },
        ]),
    { ok: state.testArt !== "misturada", text: `Imagens: ${art[0]!.toLowerCase()}${art.slice(1)}` },
    {
      falta: { ok: false, text: "Programa: ainda não foi montado." },
      antiga: { ok: false, text: "Programa: o código mudou depois da última montagem." },
      atual: { ok: true, text: "Programa: montado com o código atual." },
    }[state.build],
  ];
}

/** O que falta fazer, na ordem certa. Vazio = tudo pronto para ligar. */
export function nextSteps(state: State): Step[] {
  const sql = (file: string) => `No Supabase, abra o SQL Editor, cole o conteúdo de ${file} e clique em Run`;
  if (state.missingTable) {
    const older = olderMigrations[state.missingTable];
    return [
      older
        ? { run: `No Supabase, rode as migrações que faltam, a partir da ${older}`, why: "O banco está numa versão bem antiga. Rode npm run conferir de novo depois." }
        : { run: sql("supabase/schema.sql"), why: "É um banco novo, sem as tabelas. Rode npm run conferir de novo depois." },
    ];
  }
  const steps: Step[] = [];
  if (state.oldIds) steps.push({ run: sql("supabase/migrations/010_ids_das_cartas.sql"), why: "Sem isso, as cartas antigas das pessoas não aparecem. Nada é perdido.", stopBot: true });
  if (state.migration11 !== "atual") {
    steps.push({
      run: sql("supabase/migrations/011_plataforma.sql"),
      why: state.migration11 === "antiga" ? "O arquivo mudou desde a última vez. Pode rodar de novo: não apaga cartas." : "Liga as novidades. Não apaga cartas.",
      stopBot: true,
    });
  }
  if (state.migration12 !== "atual") {
    steps.push({ run: sql("supabase/migrations/012_lista_de_perfis.sql"), why: "Liga a lista de perfis abertos embaixo da busca do site. Não apaga nada." });
  }
  if (state.migration13 !== "atual") {
    steps.push({ run: sql("supabase/migrations/013_trocas_dupla_confirmacao.sql"), why: "Sem ela, ninguém consegue confirmar uma troca. Não apaga nada." });
  }
  if (state.bucket !== "privado" || state.missingImages.length || state.testArt === "misturada") {
    const neutral = state.testArt === "misturada" || state.testArt === "neutra";
    steps.push({
      run: neutral ? "npm run catalog:upload -- --neutras" : "npm run catalog:upload",
      why: state.bucket === "publico" ? "Fecha a pasta das artes e confere as imagens." : "Monta as cartas e envia as imagens.",
    });
  }
  if (state.build !== "atual") steps.push({ run: "npm run build", why: "Monta o programa com o código novo.", stopBot: true });
  return steps;
}
