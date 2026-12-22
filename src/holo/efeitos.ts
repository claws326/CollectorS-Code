import {
  arcoIris,
  causticas,
  faixaDeBrilho,
  facetas,
  fatias,
  linhas,
  manchas,
  metal,
  nevoa,
  particulas,
  prisma,
  purpurina,
  raios,
  separacaoRgb,
  tingir,
  type Layer,
} from "./camadas.js";

// =============================================================================
//  EFEITOS HOLOGRÁFICOS
// =============================================================================
//
//  Cada chave abaixo é uma palavra que pode ir no campo "holo-type" do
//  catalog/cards.json (na carta ou na raridade), como classes de CSS:
//
//      "holo-type": "ouro"
//      "holo-type": "galaxia purpurina"     ← efeitos se somam, na ordem escrita
//      "holo-type": "brasa intenso"         ← modificadores mudam a força
//
//  Acentos e maiúsculas são ignorados ("Galáxia" = "galaxia").
//  Se o holo da carta estiver desligado ("holo": false, na carta ou na raridade),
//  o "holo-type" é ignorado.
//
//  Há três tipos:
//    • efeito       → uma lista de camadas (ver camadas.ts) aplicadas ao GIF do Discord.
//                     O visual no álbum/Activity fica em web/src/holo.css, na classe
//                     .holo--<nome>. Ao criar um efeito novo, crie as duas partes.
//    • modificador  → muda a força de todos os efeitos da carta (ou faz pulsar).
//    • combinacao   → um atalho para várias palavras de uma vez.
//
//  Depois de mudar algo aqui: reinicie o bot (os GIFs são gerados de novo
//  sozinhos). Para ver o resultado antes: npm run holo:preview
// =============================================================================

type EffectDefinition = { tipo: "efeito"; nome: string; descricao: string; camadas: Layer[] };
type ModifierDefinition = {
  tipo: "modificador";
  nome: string;
  descricao: string;
  /** Multiplica a força do holo (1 = normal). */
  forca?: number;
  /** Faz o holo pulsar: a força vai de `minimo` até 1, `ciclos` vezes por volta do GIF. */
  pulso?: { minimo: number; ciclos: number };
};
type ComboDefinition = { tipo: "combinacao"; nome: string; descricao: string; combina: string[] };
type HoloDefinition = EffectDefinition | ModifierDefinition | ComboDefinition;

export const holoEffects = {
  // ---------------------------------------------------------------- clássicos
  "arco-iris": {
    tipo: "efeito",
    nome: "Arco-íris",
    descricao: "Faixa diagonal com todas as cores e um brilho que passa por cima.",
    camadas: [arcoIris({ forca: 0.38 }), faixaDeBrilho({ largura: 0.07, forca: 0.7 })],
  },
  prisma: {
    tipo: "efeito",
    nome: "Prisma",
    descricao: "Cores em leque circular, como o verso de um CD.",
    camadas: [prisma({ forca: 0.45, bracos: 2 }), faixaDeBrilho({ largura: 0.05, forca: 0.45 })],
  },
  purpurina: {
    tipo: "efeito",
    nome: "Purpurina",
    descricao: "Pontinhos brilhantes que piscam em momentos diferentes.",
    camadas: [
      purpurina({ densidade: 0.006, formato: "ponto", forca: 1.1, piscadas: 2 }),
      purpurina({ densidade: 0.0012, formato: "cruz", cor: "#fff6d6", forca: 1.4 }),
    ],
  },
  cristal: {
    tipo: "efeito",
    nome: "Cristal",
    descricao: "Facetas geométricas que refletem a luz em momentos diferentes.",
    camadas: [facetas({ celulas: 46, forca: 0.55, bordas: 0.45 })],
  },

  // ---------------------------------------------------------------- metálicos
  ouro: {
    tipo: "efeito",
    nome: "Ouro",
    descricao: "Dourado com reflexo quente e brilho forte.",
    camadas: [
      metal({ cores: ["#2e1a03", "#8a5a12", "#e0a93a", "#f8d77a", "#fff4cc"], forca: 0.5 }),
      faixaDeBrilho({ cor: "#fff1bf", largura: 0.06, forca: 0.75 }),
    ],
  },
  prata: {
    tipo: "efeito",
    nome: "Prata",
    descricao: "Cromado frio, com reflexo branco nítido.",
    camadas: [
      metal({ cores: ["#1a1e29", "#5d6676", "#aeb6c4", "#e6eaf1", "#ffffff"], forca: 0.5, escovado: 0.09 }),
      faixaDeBrilho({ cor: "#ffffff", largura: 0.045, forca: 0.8 }),
    ],
  },
  "ouro-rose": {
    tipo: "efeito",
    nome: "Ouro rosé",
    descricao: "Rosa metálico suave.",
    camadas: [
      metal({ cores: ["#331417", "#8f4f55", "#d99a95", "#f5c9c0", "#fff0ea"], forca: 0.48 }),
      faixaDeBrilho({ cor: "#ffe3dc", largura: 0.06, forca: 0.65 }),
    ],
  },

  // ---------------------------------------------------------------- temáticos
  galaxia: {
    tipo: "efeito",
    nome: "Galáxia",
    descricao: "Nebulosa roxa e azul.",
    camadas: [
      nevoa({ cores: ["#0b0620", "#2a0f5c", "#5b2fb8", "#d45fcf", "#7fd8ff"], forca: 0.42, escala: 2.6, modo: "mistura" }),
    ],
  },
  brasa: {
    tipo: "efeito",
    nome: "Brasa",
    descricao: "Calor laranja e vermelho, com faíscas subindo.",
    camadas: [
      nevoa({ cores: ["#6a1004", "#c8300c", "#ff6a1a", "#ffc850"], forca: 0.32, escala: 2.5, movimento: 0.08, modo: "mistura" }),
      particulas({ quantidade: 80, cor: "#ffb347", direcao: "sobe", tamanho: 1.8, forca: 1.1 }),
    ],
  },
  gelo: {
    tipo: "efeito",
    nome: "Gelo",
    descricao: "Azul claro com geada e um brilho frio.",
    camadas: [
      tingir({ cor: "#bfefff", forca: 0.22, modo: "tela" }),
      nevoa({ cores: ["#000000", "#000000", "#6fc9ff", "#ffffff"], forca: 0.4, escala: 7, movimento: 0.02, contraste: 1.4 }),
      faixaDeBrilho({ cor: "#e8fbff", largura: 0.04, forca: 0.6 }),
    ],
  },
  agua: {
    tipo: "efeito",
    nome: "Água",
    descricao: "Ondas de luz azul-esverdeada, como o reflexo no fundo de uma piscina.",
    camadas: [tingir({ cor: "#0a8fb8", forca: 0.2 }), causticas({ cor: "#a8fbff", forca: 0.6, escala: 4.5 })],
  },
  eletrico: {
    tipo: "efeito",
    nome: "Elétrico",
    descricao: "Amarelo e ciano, com pequenos raios que piscam.",
    camadas: [
      tingir({ cor: "#fff36b", forca: 0.12, modo: "tela" }),
      raios({ quantidade: 3, cor: "#fffbd0", brilho: "#5fe0ff", forca: 1 }),
      purpurina({ densidade: 0.0015, formato: "cruz", cor: "#fff36b", forca: 1.2, piscadas: 3 }),
    ],
  },
  natureza: {
    tipo: "efeito",
    nome: "Natureza",
    descricao: "Tons de verde, luz passando entre folhas e folhinhas caindo.",
    camadas: [
      tingir({ cor: "#3fa34d", forca: 0.18 }),
      nevoa({ cores: ["#000000", "#000000", "#000000", "#d7ff9e"], forca: 0.55, escala: 4, movimento: 0.05, contraste: 1.6 }),
      particulas({ quantidade: 26, cor: "#b6ff7a", direcao: "desce", tamanho: 2.2, balanco: 10, forca: 0.9 }),
    ],
  },
  sombra: {
    tipo: "efeito",
    nome: "Sombra",
    descricao: "Roxo escuro com névoa e contraste forte.",
    camadas: [
      tingir({ cor: "#3a1a55", forca: 0.4, modo: "multiplicar" }),
      nevoa({ cores: ["#000000", "#1a0b2e", "#6b2fa8", "#c58cff"], forca: 0.45, escala: 2.4, movimento: 0.1 }),
      faixaDeBrilho({ cor: "#b98cff", largura: 0.08, forca: 0.35 }),
    ],
  },

  // ---------------------------------------------------------------- estilizados
  glitch: {
    tipo: "efeito",
    nome: "Retrô / Glitch",
    descricao: "Linhas de tela antiga e cores separadas, com falhas de imagem.",
    camadas: [fatias({ quantidade: 5, deslocamento: 14 }), separacaoRgb({ deslocamento: 3 }), linhas({ forca: 0.35 })],
  },
  aquarela: {
    tipo: "efeito",
    nome: "Aquarela",
    descricao: "Manchas de cor suaves que se misturam.",
    camadas: [manchas({ forca: 0.4, escala: 2.2 })],
  },

  // ---------------------------------------------------------------- modificadores
  pulso: {
    tipo: "modificador",
    nome: "Pulso",
    descricao: "O brilho pulsa devagar, como se respirasse.",
    pulso: { minimo: 0.3, ciclos: 1 },
  },
  suave: {
    tipo: "modificador",
    nome: "Suave",
    descricao: "Deixa o holo mais fraco.",
    forca: 0.55,
  },
  intenso: {
    tipo: "modificador",
    nome: "Intenso",
    descricao: "Deixa o holo mais forte.",
    forca: 1.45,
  },

  // ---------------------------------------------------------------- combinações
  lendario: {
    tipo: "combinacao",
    nome: "Lendário",
    descricao: "Ouro + purpurina + brilho forte: o mais chamativo.",
    combina: ["ouro", "purpurina", "intenso"],
  },
} satisfies Record<string, HoloDefinition>;

/** Usado quando a carta é holográfica mas nem ela nem a raridade definem "holo-type". */
export const defaultHoloType: HoloKeyword[] = ["arco-iris"];

// =============================================================================
//  Daqui para baixo: leitura das palavras (não precisa mexer para criar efeitos).
// =============================================================================

export type HoloKeyword = keyof typeof holoEffects;
export const holoKeywords = Object.keys(holoEffects) as HoloKeyword[];

const definitions: Record<string, HoloDefinition> = holoEffects;

export function isHoloKeyword(word: string): word is HoloKeyword {
  return Object.hasOwn(definitions, word);
}

/** true quando a lista só tem modificadores (ex.: "intenso"), sem nenhum efeito. */
export function onlyModifiers(keywords: readonly HoloKeyword[]) {
  return keywords.every((word) => definitions[word]!.tipo === "modificador");
}

/** "Galáxia" → "galaxia". */
export function normalizeHoloWord(word: string) {
  return word.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();
}

// Confere as combinações uma vez, ao carregar: nomes que existem e sem ciclos.
for (const [key, definition] of Object.entries(definitions)) {
  if (definition.tipo !== "combinacao") continue;
  const visit = (word: string, path: string[]) => {
    if (!isHoloKeyword(word)) throw new Error(`Holo "${key}": a combinação usa "${word}", que não existe.`);
    if (path.includes(word)) throw new Error(`Holo "${key}": combinação em ciclo (${[...path, word].join(" → ")}).`);
    const inner = definitions[word]!;
    if (inner.tipo === "combinacao") inner.combina.forEach((next) => visit(next, [...path, word]));
  };
  definition.combina.forEach((word) => visit(word, [key]));
}

export type ResolvedHolo = {
  /** Efeitos a desenhar, na ordem (combinações já abertas). */
  effects: HoloKeyword[];
  /** Força final (produto dos modificadores). */
  strength: number;
  pulse: { minimo: number; ciclos: number } | null;
  /** Nome para mostrar, ex.: "Galáxia + Purpurina". */
  label: string;
};

/** Abre combinações e modificadores de uma lista de palavras já validada. */
export function resolveHolo(keywords: readonly HoloKeyword[]): ResolvedHolo {
  const effects: HoloKeyword[] = [];
  let strength = 1;
  let pulse: ResolvedHolo["pulse"] = null;

  const visit = (word: string) => {
    const definition = definitions[word]!;
    if (definition.tipo === "combinacao") {
      definition.combina.forEach(visit);
    } else if (definition.tipo === "modificador") {
      strength *= definition.forca ?? 1;
      if (definition.pulso) pulse = definition.pulso;
    } else if (!effects.includes(word as HoloKeyword)) {
      effects.push(word as HoloKeyword);
    }
  };
  keywords.forEach(visit);

  // Só modificadores ("holo-type": "intenso"): aplica sobre o efeito padrão.
  if (effects.length === 0) effects.push(...defaultHoloType);

  const named = keywords.filter((word) => definitions[word]!.tipo !== "modificador");
  const label = (named.length ? named : effects).map((word) => definitions[word]!.nome).join(" + ");

  return { effects, strength, pulse, label };
}

export function layersOf(keyword: HoloKeyword): Layer[] {
  const definition = definitions[keyword]!;
  return definition.tipo === "efeito" ? definition.camadas : [];
}
