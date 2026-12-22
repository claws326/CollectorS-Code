import { ApplicationCommandOptionType, ApplicationCommandType, MessageFlags } from "discord.js";
import { english, langOf, texts } from "../i18n.js";
import { createCommand } from "../index.js";
import { profileMessage, visibility } from "../telas.js";
import { replyWithCommandError } from "./helpers.js";

createCommand({
  name: "perfil",
  nameLocalizations: english("profile"),
  description: "Veja o perfil de alguém: carta em destaque, coleção e álbuns.",
  descriptionLocalizations: english("See someone's profile: featured card, collection and albums."),
  type: ApplicationCommandType.ChatInput,
  options: [
    {
      name: "usuario",
      nameLocalizations: english("user"),
      description: "Pessoa cujo perfil você quer ver",
      descriptionLocalizations: english("Person whose profile you want to see"),
      type: ApplicationCommandOptionType.User,
    },
  ],
  async run(interaction) {
    const lang = langOf(interaction);
    try {
      const target = interaction.options.getUser("usuario") ?? interaction.user;
      const mode = await visibility(target.id, interaction.user.id);
      await interaction.deferReply(mode === "canal" ? {} : { flags: MessageFlags.Ephemeral });
      if (mode === "fechado") {
        await interaction.editReply({ content: texts(lang).profileClosed });
        return;
      }
      const member = interaction.options.getMember("usuario") ?? (target.id === interaction.user.id ? interaction.member : null);
      const name = member && "displayName" in member ? member.displayName : target.displayName;
      await interaction.editReply(await profileMessage(lang, target, name, mode === "particular"));
    } catch (error) {
      await replyWithCommandError(interaction, error);
    }
  },
});
