import { ApplicationCommandOptionType, ApplicationCommandType, EmbedBuilder } from "discord.js";
import { backgroundColor } from "../../services/backgrounds.js";
import { activeCards, catalog, getCard, isObtainable } from "../../services/catalog.js";
import { getCollection } from "../../services/collection.js";
import { rewardOf, rewardTitle } from "../../services/premios.js";
import { canSeeProfile, getProfileSettings } from "../../services/profile.js";
import { english, langOf, pick, texts } from "../i18n.js";
import { createCommand } from "../index.js";
import { brandColor, cardImageAttachment, hexColor, inventoryRow, replyWithCommandError } from "./helpers.js";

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
    const t = texts(lang);
    try {
      await interaction.deferReply();

      const target = interaction.options.getUser("usuario") ?? interaction.user;
      if (!(await canSeeProfile(target.id, interaction.user.id))) {
        await interaction.editReply({ content: t.profileClosed });
        return;
      }
      const member = interaction.options.getMember("usuario") ?? (target.id === interaction.user.id ? interaction.member : null);
      const name = member && "displayName" in member ? member.displayName : target.displayName;

      const [entries, profile] = await Promise.all([getCollection(target.id), getProfileSettings(target.id)]);
      const owned = new Map(entries.map((entry) => [entry.card.id, entry.quantity]));
      const total = activeCards().length;
      const showcase = profile.showcase.cardId ? getCard(profile.showcase.cardId) : undefined;

      const titleAlbum = catalog.albums.find((album) => rewardOf(album) === profile.title);
      const title = titleAlbum ? rewardTitle(titleAlbum) : null;

      const albumLines = catalog.albums.slice(0, 8).map((album) => {
        const have = album.cardIds.filter((id) => owned.has(id)).length;
        return `📒 ${pick(lang, album.title, album["title-en"])} · **${have}/${album.cardIds.length}**${album.cardIds.length === album.size && have === album.size ? " ✅" : ""}`;
      });

      const embed = new EmbedBuilder()
        .setColor(hexColor(backgroundColor(profile.banner, `#${brandColor.toString(16)}`)))
        .setAuthor({ name: t.profileOf(name), iconURL: target.displayAvatarURL({ size: 128 }) })
        .setThumbnail(target.displayAvatarURL({ size: 256 }))
        .setDescription(
          [
            title ? t.title(pick(lang, title.name, title.nameEn)) : null,
            t.inCollection(entries.filter((entry) => isObtainable(entry.card)).length, total),
            showcase ? t.featured(`${showcase.rarityInfo.symbol} ${showcase.name}`) : null,
            albumLines.length ? `\n${albumLines.join("\n")}` : null,
          ]
            .filter(Boolean)
            .join("\n"),
        )
        .setFooter({ text: t.profileFooter });
      // O bucket é privado: a carta em destaque vai anexada à mensagem, não como link.
      const showcaseFile = showcase ? await cardImageAttachment(showcase).catch(() => null) : null;
      if (showcaseFile) embed.setImage(`attachment://${showcaseFile.name}`);

      await interaction.editReply({ embeds: [embed], files: showcaseFile ? [showcaseFile] : [], components: [inventoryRow(lang)], allowedMentions: { users: [] } });
    } catch (error) {
      await replyWithCommandError(interaction, error);
    }
  },
});
