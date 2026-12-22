import { ResponderType } from "@constatic/base";
import { inventoryButtonId, launchInventory, legacyInventoryButtonId } from "../commands/helpers.js";
import { createResponder } from "../index.js";

// Botão "Abrir inventory" das mensagens de /pacote e /colecao (e o "Abrir álbum" das antigas).
for (const customId of [inventoryButtonId, legacyInventoryButtonId]) {
  createResponder({
    customId,
    types: [ResponderType.Button],
    async run(interaction) {
      await launchInventory(interaction);
    },
  });
}
