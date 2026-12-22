import {
  ApplicationCommandOptionType,
  ApplicationCommandType,
} from "discord.js";
import { activeCards, isObtainable } from "../../services/catalog.js";
import { getCollection } from "../../services/collection.js";
import { getFavoriteCounts } from "../../services/favorites.js";
import { canSeeProfile } from "../../services/profile.js";
import { english, langOf, texts } from "../i18n.js";
import { createCommand } from "../index.js";
import { cardActionRows, cardEmbed, cardImageAttachment, inventoryRow, replyWithCommandError } from "./helpers.js";

const pageSize = 10;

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
    const t = texts(lang);
    try {
      await interaction.deferReply();

      const targetUser = interaction.options.getUser("usuario") ?? interaction.user;
      const page = interaction.options.getInteger("pagina") ?? 1;
      if (!(await canSeeProfile(targetUser.id, interaction.user.id))) {
        await interaction.editReply({ content: t.profileClosed });
        return;
      }
      // Carta especial de outra pessoa não aparece aqui: só no mostruário, se ela quiser.
      const entries = (await getCollection(targetUser.id)).filter((entry) => !entry.card.special || targetUser.id === interaction.user.id);
      const total = activeCards().length;

      if (!entries.length) {
        await interaction.editReply({
          content: t.noCards(`${targetUser}`),
          allowedMentions: { users: [] },
        });
        return;
      }

      const pageCount = Math.ceil(entries.length / pageSize);
      if (page > pageCount) {
        await interaction.editReply(
          t.pageRange(pageCount),
        );
        return;
      }

      const firstEntry = (page - 1) * pageSize;
      const pageEntries = entries.slice(firstEntry, firstEntry + pageSize);
      // Cartas tiradas do catálogo (active: false) aparecem na lista, mas não contam no progresso.
      const have = entries.filter((entry) => isObtainable(entry.card)).length;
      const percent = total ? Math.round((have / total) * 100) : 0;
      const copies = entries.reduce((sum, entry) => sum + entry.quantity, 0);
      const pageCards = pageEntries.map((entry) => entry.card);
      const counts = await getFavoriteCounts(pageCards.map((card) => card.id)).catch(() => new Map<string, number>());
      // O bucket é privado: as imagens vão anexadas à mensagem, não como link.
      const files = await Promise.all(pageCards.map((card) => cardImageAttachment(card).catch(() => null)));

      await interaction.editReply({
        content: [
          t.collectionHeader(`${targetUser}`, have, total, percent) +
            (copies > entries.length ? t.withDuplicates(copies) : ""),
          pageCount > 1 ? t.page(page, pageCount) : null,
          t.seeFullInventory,
        ]
          .filter(Boolean)
          .join("\n"),
        embeds: pageEntries.map((entry, index) =>
          cardEmbed(lang, entry.card, { quantity: entry.quantity, attachmentName: files[index]?.name ?? undefined }),
        ),
        files: files.filter((file) => file !== null),
        components: [...cardActionRows(lang, pageCards, counts), inventoryRow(lang)],
        allowedMentions: { users: [] },
      });
    } catch (error) {
      await replyWithCommandError(interaction, error);
    }
  },
});
