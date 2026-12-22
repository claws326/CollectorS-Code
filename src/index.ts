import "./services/entry-point.js";
import { bootstrap } from "@constatic/base";
import { GatewayIntentBits } from "discord.js";
import { env } from "./env.js";
import { catalog } from "./services/catalog.js";
import { startWebServer } from "./web/server.js";

console.log(`🃏 Catálogo carregado: ${catalog.cards.length} cartas, ${catalog.rarities.length} raridades.`);

const { client } = await bootstrap({
  meta: import.meta,
  env,
  intents: [GatewayIntentBits.Guilds],
  errorHandler(error) {
    console.error("Erro não tratado no bot:", error);
  },
});

startWebServer(client);
