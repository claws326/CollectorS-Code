import { setTimeout as sleep } from "node:timers/promises";
import { ApplicationCommandType, AttachmentBuilder, EmbedBuilder } from "discord.js";
import type { CatalogCard } from "../../services/catalog.js";
import { openDailyPack } from "../../services/collection.js";
import { getFavoriteCounts } from "../../services/favorites.js";
import { getHoloGif } from "../../services/holo.js";
import { english, langOf, texts } from "../i18n.js";
import { createCommand } from "../index.js";
import {
  brandColor,
  cardActionRows,
  cardEmbed,
  cardImageAttachment,
  hiddenCardEmbed,
  inventoryRow,
  nextPackTimestamp,
  packOwnerFrom,
  replyWithCommandError,
} from "./helpers.js";

const revealDelayMs = 1100;

async function renderHolo(card: CatalogCard) {
  if (!card.holo) return null;
  try {
    return await getHoloGif(card);
  } catch (error) {
    // Sem o GIF, a carta aparece com a arte normal.
    console.error(`Não consegui gerar o holo de ${card.id}:`, error);
    return null;
  }
}

createCommand({
  name: "pacote",
  nameLocalizations: english("pack"),
  description: "Abra seu pacote diário e receba três cartas.",
  descriptionLocalizations: english("Open your daily pack and get three cards."),
  type: ApplicationCommandType.ChatInput,
  async run(interaction) {
    const lang = langOf(interaction);
    const t = texts(lang);
    try {
      await interaction.deferReply();

      const opened = await openDailyPack(packOwnerFrom(interaction));
      const cards = opened.map((entry) => entry.card);
      // Os GIFs são gerados enquanto a revelação acontece.
      const holoRenders = Promise.all(cards.map(renderHolo));
      const mention = { users: [interaction.user.id] };

      await interaction.editReply({
        content: t.packOpening(`${interaction.user}`),
        embeds: [
          new EmbedBuilder()
            .setColor(brandColor)
            .setTitle("📦  Sonaria Collector")
            .setDescription(t.packShakes),
        ],
        allowedMentions: mention,
      });
      await sleep(revealDelayMs);

      // Revelação em etapas: da carta mais comum para a mais rara.
      for (let revealed = 1; revealed < cards.length; revealed++) {
        await interaction.editReply({
          embeds: cards.map((card, index) =>
            index < revealed
              ? cardEmbed(lang, card, { position: index + 1, withImage: false, quantity: opened[index]!.quantity })
              : hiddenCardEmbed(lang, index + 1),
          ),
        });
        await sleep(revealDelayMs);
      }

      const gifs = await holoRenders;
      const counts = await getFavoriteCounts(cards.map((card) => card.id)).catch(() => new Map<string, number>());
      // Sem GIF holo, anexa a imagem da carta (o bucket é privado: não há link público).
      const files = await Promise.all(
        cards.map((card, index) => {
          const gif = gifs[index];
          if (gif) return new AttachmentBuilder(gif, { name: `${card.id}.gif` });
          return cardImageAttachment(card).catch(() => null);
        }),
      );
      const embeds = cards.map((card, index) =>
        cardEmbed(lang, card, { position: index + 1, attachmentName: files[index]?.name ?? undefined, quantity: opened[index]!.quantity }),
      );

      await interaction.editReply({
        content: t.packOpened(`${interaction.user}`, nextPackTimestamp()),
        embeds,
        files: files.filter((file): file is AttachmentBuilder => file !== null),
        components: [...cardActionRows(lang, cards, counts), inventoryRow(lang)],
        allowedMentions: mention,
      });
    } catch (error) {
      await replyWithCommandError(interaction, error);
    }
  },
});
