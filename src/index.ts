import "./services/entry-point.js";
import { bootstrap } from "@constatic/base";
import { GatewayIntentBits } from "discord.js";
import { env } from "./env.js";
import { startHistoryCleanup } from "./services/historico.js";
import { catalog, collaboratorMode, testMode } from "./services/catalog.js";
import { startWebServer } from "./web/server.js";

console.log(`🃏 Catálogo carregado: ${catalog.cards.length} cartas, ${catalog.rarities.length} raridades.`);
if (testMode) {
  console.warn("🧪 MODO DE TESTE: as cartas de teste estão ligadas. Use só em servidor fechado; para o público, npm start.");
  if (!env.GUILD_ID) console.warn("⚠ GUILD_ID está vazio: os comandos ficam em TODOS os servidores do bot, com as cartas de teste.");
}

if (collaboratorMode) console.log("🎨 TESTE COM COLABORADORES: cartas de teste com imagem neutra, 1 pacote por dia.");

const { client } = await bootstrap({
  meta: import.meta,
  env,
  intents: [GatewayIntentBits.Guilds],
  errorHandler(error) {
    console.error("Erro não tratado no bot:", error);
  },
});

startWebServer(client);
startHistoryCleanup();
