import { setTimeout as sleep } from "node:timers/promises";
import { ApplicationCommandType, AttachmentBuilder, EmbedBuilder } from "discord.js";
import { activeCards, getCard, type CatalogCard } from "../../services/catalog.js";
import { getPackStatus, openPack } from "../../services/collection.js";
import { syncRewards } from "../../services/premios.js";
import { getProgress } from "../../services/progresso.js";
import { packSummary } from "../../services/resumo.js";
import { getFavoriteCounts } from "../../services/favorites.js";
import { getHoloGif } from "../../services/holo.js";
import { english, langOf, pick, texts } from "../i18n.js";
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
  description: "Abra um pacote e receba três cartas.",
  descriptionLocalizations: english("Open a pack and get three cards."),
  type: ApplicationCommandType.ChatInput,
  async run(interaction) {
    const lang = langOf(interaction);
    const t = texts(lang);
    try {
      await interaction.deferReply();

      const pack = await openPack(packOwnerFrom(interaction), "comando");
      const opened = pack.cards;
      const cards = opened.map((entry) => entry.card);
      // Os GIFs são gerados enquanto a revelação acontece.
      const holoRenders = Promise.all(cards.map(renderHolo));
      const mention = { users: [interaction.user.id] };

      await interaction.editReply({
        content: t.packOpening(`${interaction.user}`),
        embeds: [
          new EmbedBuilder()
            .setColor(brandColor)
            .setTitle("📦  CollectorS")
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
      // O pacote já está gravado: se o resumo falhar, as cartas aparecem do mesmo jeito.
      const [status, progress, rewards] = await Promise.all([
        getPackStatus(interaction.user.id),
        getProgress(interaction.user.id, pack.owned),
        syncRewards(interaction.user.id, pack.owned),
      ]).catch((error) => {
        console.error("Não consegui montar o resumo do pacote:", error);
        return [null, null, null] as const;
      });
      const summary = packSummary(pack);
      const barLine = () => {
        if (!progress) return null;
        if (progress.points < progress.goal) return t.summaryBar(progress.points, progress.goal);
        if (activeCards().every((card) => pack.owned.has(card.id))) return t.summaryBarSaved;
        return t.summaryBarFull(progress.target ? getCard(progress.target)!.name : null);
      };
      const done = rewards?.fresh[0];
      const summaryLines = [
        summary.newCards ? t.summaryNew(summary.newCards) : null,
        barLine(),
        done
          ? t.summaryDone(pick(lang, done.title, done["title-en"]))
          : summary.album
          ? t.summaryAlbum(pick(lang, summary.album.album.title, summary.album.album["title-en"]), summary.album.have, summary.album.total)
          : null,
      ].filter(Boolean);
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
        content: [
          status && status.count > 0
            ? t.packOpenedMore(`${interaction.user}`, status.count)
            : t.packOpened(`${interaction.user}`, nextPackTimestamp()),
          ...summaryLines,
        ].join("\n"),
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
