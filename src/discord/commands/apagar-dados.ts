import {
  ActionRowBuilder,
  ApplicationCommandType,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} from "discord.js";
import { english, langOf, texts } from "../i18n.js";
import { createCommand } from "../index.js";

export const deleteDataButtonId = "dados/apagar";
export const keepDataButtonId = "dados/manter";

// Só explica e pede confirmação. Quem apaga é o botão (src/discord/responders/dados.ts).
createCommand({
  name: "apagar-dados",
  nameLocalizations: english("delete-data"),
  description: "Apague suas cartas, seu perfil e tudo o que guardamos sobre você.",
  descriptionLocalizations: english("Delete your cards, your profile and everything we store about you."),
  type: ApplicationCommandType.ChatInput,
  async run(interaction) {
    const t = texts(langOf(interaction));
    await interaction.reply({
      content: t.deleteAsk,
      flags: MessageFlags.Ephemeral,
      components: [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId(keepDataButtonId).setStyle(ButtonStyle.Secondary).setLabel(t.deleteCancel),
          new ButtonBuilder().setCustomId(deleteDataButtonId).setStyle(ButtonStyle.Danger).setLabel(t.deleteConfirm),
        ),
      ],
    });
  },
});
