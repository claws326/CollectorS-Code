import { ResponderType } from "@constatic/base";
import { MessageFlags, type ButtonInteraction, type StringSelectMenuInteraction } from "discord.js";
import { getAlbum } from "../../services/catalog.js";
import { getCollection } from "../../services/collection.js";
import { albumEmbed, albumMenuId, inventoryRow } from "../commands/helpers.js";
import { langOf, texts } from "../i18n.js";
import { createResponder } from "../index.js";

// 📒 "Ver álbum": mostra (só para quem clicou) o álbum da carta com o progresso da pessoa.
async function showAlbum(interaction: ButtonInteraction | StringSelectMenuInteraction, albumId: string) {
  const lang = langOf(interaction);
  const t = texts(lang);
  const album = getAlbum(albumId);
  if (!album) {
    await interaction.reply({ content: t.albumGone, flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const owned = new Map((await getCollection(interaction.user.id)).map((entry) => [entry.card.id, entry.quantity]));
    await interaction.editReply({ embeds: [albumEmbed(lang, album, owned)], components: [inventoryRow(lang)] });
  } catch (error) {
    console.error("Erro ao mostrar álbum:", error);
    await interaction.editReply({ content: t.albumError });
  }
}

createResponder({
  customId: albumMenuId,
  types: [ResponderType.StringSelect],
  async run(interaction) {
    await showAlbum(interaction, interaction.values[0]!);
  },
});

createResponder({
  customId: "album/ver/:albumId",
  types: [ResponderType.Button],
  async run(interaction, { albumId }) {
    await showAlbum(interaction, albumId);
  },
});
