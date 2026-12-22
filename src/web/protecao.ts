// Proteção das artes contra robôs de IA (contrato com os artistas).
//
// Três camadas, todas aplicadas pelo servidor em src/web/server.ts:
//   1. Bloqueio: robôs de IA conhecidos (pelo "User-Agent") recebem "403 Acesso negado" em
//      qualquer endereço. Funciona com qualquer túnel, inclusive o trycloudflare.
//   2. Aviso: /robots.txt proíbe robôs de IA (e buscadores) de ler o site.
//   3. Marcações: todas as respostas levam o cabeçalho X-Robots-Tag com "noai"/"noimageai" e
//      a reserva de mineração de dados (TDM, padrão europeu), também em /.well-known/tdmrep.json.
//
// Robôs honestos respeitam os avisos (camadas 2 e 3); os que se identificam são barrados (1).
// Um robô que finge ser um navegador comum não é detectado aqui: para isso, use as proteções
// do painel do Cloudflare com um domínio próprio (veja o README, "Proteção das artes").
//
// Para bloquear um robô novo, adicione o nome dele em aiBots e reinicie o bot.

/** Nomes de robôs de IA (trechos do User-Agent, sem diferenciar maiúsculas). */
export const aiBots = [
  // OpenAI
  "GPTBot",
  "ChatGPT-User",
  "OAI-SearchBot",
  // Anthropic
  "ClaudeBot",
  "Claude-User",
  "Claude-SearchBot",
  "Claude-Web",
  "anthropic-ai",
  // Google (IA)
  "Google-Extended",
  "GoogleOther",
  "Google-CloudVertexBot",
  // Meta
  "meta-externalagent",
  "meta-externalfetcher",
  "FacebookBot",
  // Apple, Amazon, ByteDance, Perplexity
  "Applebot-Extended",
  "Amazonbot",
  "Bytespider",
  "TikTokSpider",
  "PerplexityBot",
  "Perplexity-User",
  // Outros coletores de dados para IA
  "CCBot",
  "cohere-ai",
  "cohere-training-data-crawler",
  "Diffbot",
  "DuckAssistBot",
  "MistralAI-User",
  "AI2Bot",
  "Ai2Bot-Dolma",
  "img2dataset",
  "ImagesiftBot",
  "Omgilibot",
  "Timpibot",
  "YouBot",
  "PanguBot",
  "PetalBot",
  "Kangaroo Bot",
  "Webzio-Extended",
  "iaskspider",
  "FirecrawlAgent",
  "Crawlspace",
  "Brightbot",
  "Scrapy",
];

const aiBotPattern = new RegExp(aiBots.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i");

/** true se o User-Agent for de um robô de IA conhecido. */
export function isAiBot(userAgent: string | undefined) {
  return Boolean(userAgent && aiBotPattern.test(userAgent));
}

/** Cabeçalhos de "não use para IA" colocados em todas as respostas. */
export const protectionHeaders: Record<string, string> = {
  // noai / noimageai: não usar o conteúdo nem as imagens para treinar IA.
  // noindex, noimageindex etc.: não mostrar o site nem as imagens em buscadores.
  "X-Robots-Tag": "noindex, nofollow, noarchive, nosnippet, noimageindex, noai, noimageai",
  // Reserva de direitos de mineração de texto e dados (TDM Reservation Protocol, W3C).
  "tdm-reservation": "1",
};

/** /robots.txt: proíbe todos os robôs; os de IA também são listados um a um. */
export const robotsTxt = [
  "# Sonaria Collector",
  "# As artes desta plataforma são protegidas por contrato com os artistas.",
  "# É proibido coletar, analisar ou usar qualquer conteúdo ou imagem deste site",
  "# para treinar, ajustar ou alimentar sistemas de inteligência artificial.",
  "",
  ...aiBots.flatMap((name) => [`User-agent: ${name}`, "Disallow: /", ""]),
  "User-agent: *",
  "Disallow: /",
  "",
].join("\n");

/** /.well-known/tdmrep.json: reserva de mineração de dados para todo o site. */
export const tdmRep = JSON.stringify([{ location: "/", "tdm-reservation": 1 }]);
