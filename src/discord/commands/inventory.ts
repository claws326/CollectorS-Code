import { ApplicationCommandType } from "discord.js";
import { english } from "../i18n.js";
import { createCommand } from "../index.js";
import { launchInventory } from "./helpers.js";

// Abre a Activity do Sonaria Collector (inventory com holo, álbuns e abertura de pacote).
createCommand({
  name: "inventory",
  description: "Abra o inventory interativo do Sonaria Collector.",
  descriptionLocalizations: english("Open the Sonaria Collector interactive inventory."),
  type: ApplicationCommandType.ChatInput,
  async run(interaction) {
    await launchInventory(interaction);
  },
});
