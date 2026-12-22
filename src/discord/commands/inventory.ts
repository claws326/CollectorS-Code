import { ApplicationCommandType } from "discord.js";
import { english } from "../i18n.js";
import { createCommand } from "../index.js";
import { launchInventory } from "./helpers.js";

// Abre a Activity do CollectorS (inventory com holo, álbuns e abertura de pacote).
createCommand({
  name: "inventory",
  description: "Abra suas cartas, álbuns e pacotes.",
  descriptionLocalizations: english("Open your cards, albums and packs."),
  type: ApplicationCommandType.ChatInput,
  async run(interaction) {
    await launchInventory(interaction);
  },
});
