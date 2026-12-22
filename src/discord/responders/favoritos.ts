import { ResponderType } from "@constatic/base";
import { MessageFlags, type ButtonInteraction, type StringSelectMenuInteraction } from "discord.js";
import { getCard } from "../../services/catalog.js";
import { FavoriteError, getFavoriteCounts, toggleFavorite } from "../../services/favorites.js";
import { favoriteCardIds, favoriteMenuId, refreshFavoriteRows } from "../commands/helpers.js";
import { langOf, texts } from "../i18n.js";
import { createResponder } from "../index.js";

// ⭐ nas mensagens de /pacote e /colecao: cada pessoa marca/desmarca na própria lista.
async function handleToggle(interaction: ButtonInteraction | StringSelectMenuInteraction, cardId: string) {
  const t = texts(langOf(interaction));
  const card = getCard(cardId);
  if (!card) {
    await interaction.reply({ content: t.cardGone, flags: MessageFlags.Ephemeral });
    return;
  }

  let result: { favorited: boolean; favorites: number };
  try {
    result = await toggleFavorite(interaction.user.id, card.id);
  } catch (error) {
    const content =
      error instanceof FavoriteError && error.code === "CARD_NOT_OWNED"
        ? t.onlyOwnedFavorite(card.name)
        : t.favoriteError;
    if (!(error instanceof FavoriteError)) console.error("Erro ao favoritar:", error);
    await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    return;
  }

  // Atualiza o total em todos os botões da mensagem (o total é de todo mundo).
  const counts = await getFavoriteCounts(favoriteCardIds(interaction.message)).catch(() => new Map([[card.id, result.favorites]]));
  await interaction.update({ components: refreshFavoriteRows(interaction.message, counts) });

  const people = t.people(result.favorites);
  await interaction.followUp({
    content: result.favorited
      ? t.favoriteAdded(card.name, people)
      : t.favoriteRemoved(card.name, people),
    flags: MessageFlags.Ephemeral,
  });
}

createResponder({
  customId: favoriteMenuId,
  types: [ResponderType.StringSelect],
  async run(interaction) {
    await handleToggle(interaction, interaction.values[0]!);
  },
});

createResponder({
  customId: "favorito/:cardId",
  types: [ResponderType.Button],
  async run(interaction, { cardId }) {
    await handleToggle(interaction, cardId);
  },
});
