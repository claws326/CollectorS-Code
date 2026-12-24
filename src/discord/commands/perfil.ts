import { ApplicationCommandType, MessageFlags, type ChatInputCommandInteraction } from "discord.js";
import { findTarget, targetOptions, type Target } from "../alvo.js";
import { english, langOf, texts, type Lang } from "../i18n.js";
import { createCommand } from "../index.js";
import { bannerMessage, displayMessage, profileMessage, visibility } from "../telas.js";
import { replyWithCommandError } from "./helpers.js";

// /perfil, /banner e /display: a pessoa pode ser escolhida pela menção ("usuario") ou pelo nome ("nome":
// nome de usuário, @usuário ou apelido). Perfil fechado de outra pessoa não aparece; o próprio, só para a dona.

type Build = (lang: Lang, target: Target["user"], name: string, isPrivate: boolean) => Promise<Parameters<ChatInputCommandInteraction["editReply"]>[0]>;

async function answer(interaction: ChatInputCommandInteraction, required: boolean, build: Build) {
  const lang = langOf(interaction);
  const t = texts(lang);
  try {
    // O Discord espera só 3 segundos pela primeira resposta, e a escolha entre canal e particular (visibility)
    // ainda gasta até 1,8 s. Se a busca pelo nome demorar, a resposta fica só para quem pediu.
    const lookup = findTarget(interaction, required);
    const target = await Promise.race([lookup, new Promise<"slow">((resolve) => setTimeout(() => resolve("slow"), 800).unref())]);
    if (target === "slow") {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const found = await lookup;
      if (typeof found === "string") {
        await interaction.editReply({ content: found === "missing" ? t.needsName : t.profileNotFound(interaction.options.getString("nome") ?? "") });
        return;
      }
      const mode = await visibility(found.user.id, interaction.user.id);
      if (mode === "fechado") {
        await interaction.editReply({ content: t.profileClosed });
        return;
      }
      // Já respondeu em particular: a resposta fica particular, com o botão de mostrar no canal para a própria pessoa.
      await interaction.editReply(await build(lang, found.user, found.name, found.user.id === interaction.user.id));
      return;
    }
    if (typeof target === "string") {
      await interaction.reply({
        content: target === "missing" ? t.needsName : t.profileNotFound(interaction.options.getString("nome") ?? ""),
        flags: MessageFlags.Ephemeral,
        allowedMentions: { users: [] },
      });
      return;
    }
    const mode = await visibility(target.user.id, interaction.user.id);
    await interaction.deferReply(mode === "canal" ? {} : { flags: MessageFlags.Ephemeral });
    if (mode === "fechado") {
      await interaction.editReply({ content: t.profileClosed });
      return;
    }
    await interaction.editReply(await build(lang, target.user, target.name, mode === "particular"));
  } catch (error) {
    await replyWithCommandError(interaction, error);
  }
}

createCommand({
  name: "perfil",
  nameLocalizations: english("profile"),
  description: "Veja o perfil de alguém: banner, Display, coleção e álbuns.",
  descriptionLocalizations: english("See someone's profile: banner, display, collection and albums."),
  type: ApplicationCommandType.ChatInput,
  options: targetOptions(false),
  async run(interaction) {
    await answer(interaction, false, profileMessage);
  },
});

createCommand({
  name: "banner",
  nameLocalizations: english("banner"),
  description: "Veja o banner do perfil de alguém.",
  descriptionLocalizations: english("See someone's profile banner."),
  type: ApplicationCommandType.ChatInput,
  options: targetOptions(true),
  async run(interaction) {
    await answer(interaction, true, bannerMessage);
  },
});

createCommand({
  name: "display",
  nameLocalizations: english("display"),
  description: "Veja o Display (cartas em exibição) do perfil de alguém.",
  descriptionLocalizations: english("See someone's profile display (featured cards)."),
  type: ApplicationCommandType.ChatInput,
  options: targetOptions(true),
  async run(interaction) {
    await answer(interaction, true, displayMessage);
  },
});
