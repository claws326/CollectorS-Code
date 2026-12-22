import { ApplicationCommandOptionType, ApplicationCommandType, MessageFlags } from "discord.js";
import { english, langOf, texts } from "../i18n.js";
import { createCommand } from "../index.js";
import { collectionMessage, visibility } from "../telas.js";
import { replyWithCommandError } from "./helpers.js";

createCommand({
  name: "colecao",
  nameLocalizations: english("collection"),
  description: "Veja as cartas da sua coleção ou da coleção de alguém.",
  descriptionLocalizations: english("See the cards in your collection or someone else's."),
  type: ApplicationCommandType.ChatInput,
  options: [
    {
      name: "usuario",
      nameLocalizations: english("user"),
      description: "Pessoa cuja coleção você quer ver",
      descriptionLocalizations: english("Person whose collection you want to see"),
      type: ApplicationCommandOptionType.User,
    },
    {
      name: "pagina",
      nameLocalizations: english("page"),
      description: "Página da coleção",
      descriptionLocalizations: english("Collection page"),
      type: ApplicationCommandOptionType.Integer,
      minValue: 1,
    },
  ],
  async run(interaction) {
    const lang = langOf(interaction);
    try {
      const target = interaction.options.getUser("usuario") ?? interaction.user;
      const page = interaction.options.getInteger("pagina") ?? 1;
      const mode = await visibility(target.id, interaction.user.id);
      await interaction.deferReply(mode === "canal" ? {} : { flags: MessageFlags.Ephemeral });
      if (mode === "fechado") {
        await interaction.editReply({ content: texts(lang).profileClosed });
        return;
      }
      await interaction.editReply(await collectionMessage(lang, target, page, mode === "particular"));
    } catch (error) {
      await replyWithCommandError(interaction, error);
    }
  },
});
