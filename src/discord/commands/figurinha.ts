import {
  ApplicationCommandOptionType,
  ApplicationCommandType,
  MessageFlags,
} from "discord.js";
import { findCardByName, isObtainable } from "../../services/catalog.js";
import { getCollection, ownsCard } from "../../services/collection.js";
import { english, langOf, texts } from "../i18n.js";
import { createCommand } from "../index.js";
import { replyWithCommandError } from "./helpers.js";

createCommand({
  name: "figurinha",
  nameLocalizations: english("sticker"),
  description: "Envie uma figurinha de uma carta que você desbloqueou.",
  descriptionLocalizations: english("Send the sticker of a card you unlocked."),
  type: ApplicationCommandType.ChatInput,
  options: [
    {
      name: "carta",
      nameLocalizations: english("card"),
      description: "Nome da carta, como aparece na coleção",
      descriptionLocalizations: english("Card name, as shown in the collection"),
      type: ApplicationCommandOptionType.String,
      required: true,
      autocomplete: async (interaction) => {
        const fragment = interaction.options.getFocused().trim().toLowerCase();
        try {
          // Sugere só cartas que a pessoa tem e que possuem figurinha.
          const owned = await getCollection(interaction.user.id);
          return owned
            .filter((entry) => entry.card.sticker && entry.card.name.toLowerCase().includes(fragment))
            .slice(0, 25)
            .map((entry) => ({ name: entry.card.name, value: entry.card.name }));
        } catch (error) {
          console.error("Erro no autocomplete de /figurinha:", error);
          return [];
        }
      },
    },
  ],
  async run(interaction) {
    const t = texts(langOf(interaction));
    try {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const card = findCardByName(interaction.options.getString("carta", true));
      const owned = card ? await ownsCard(interaction.user.id, card.id) : false;
      // Carta especial, desligada ou que ainda não estreou, de quem não tem: a mesma resposta de carta que não existe.
      if (!card || (!owned && !isObtainable(card))) {
        await interaction.editReply(t.stickerNotFound);
        return;
      }

      if (!owned) {
        await interaction.editReply(t.stickerLocked);
        return;
      }

      if (!card.sticker) {
        await interaction.editReply(t.stickerMissing);
        return;
      }

      const channel = interaction.channel;
      if (!channel?.isTextBased() || !("send" in channel)) {
        await interaction.editReply(t.stickerChannel);
        return;
      }

      await channel.send({
        content: t.stickerUnlocked(`${interaction.user}`, card.name),
        stickers: [card.sticker],
        allowedMentions: { users: [interaction.user.id] },
      });
      await interaction.editReply(t.stickerSent(card.name));
    } catch (error) {
      await replyWithCommandError(interaction, error);
    }
  },
});
