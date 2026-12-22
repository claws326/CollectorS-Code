import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type User } from "discord.js";
import { backgroundColor } from "../services/backgrounds.js";
import { activeCards, catalog, getCard, isObtainable } from "../services/catalog.js";
import { getCollection } from "../services/collection.js";
import { getFavoriteCounts } from "../services/favorites.js";
import { findPiece, testReward } from "../services/pecas.js";
import { rewardOf, rewardTitle } from "../services/premios.js";
import { canSeeProfile, getProfileSettings } from "../services/profile.js";
import { brandColor, cardActionRows, cardEmbed, cardImageAttachment, hexColor, inventoryRow } from "./commands/helpers.js";
import { pick, texts, type Lang } from "./i18n.js";

// Mensagens do /perfil e do /colecao. Ficam aqui porque o botão "Mostrar no canal" monta as mesmas.
// Com o perfil fechado, a resposta é só para a própria pessoa, e o botão publica daquela vez.

const pageSize = 10;

/**
 * Como responder sobre o perfil de alguém: "canal" (perfil aberto), "particular" (o próprio perfil fechado)
 * ou "fechado" (perfil fechado de outra pessoa). Demora ou falha na leitura conta como fechado, porque
 * o Discord só espera 3 segundos e a escolha entre canal e particular vem antes de tudo.
 */
export async function visibility(targetId: string, viewerId: string): Promise<"canal" | "particular" | "fechado"> {
  const slow = new Promise<false>((resolve) => setTimeout(() => resolve(false), 1800).unref());
  // Id vazio: lê se o perfil é aberto, mesmo quando quem pede é a dona.
  const open = await Promise.race([canSeeProfile(targetId, "").catch(() => false), slow]);
  if (open) return "canal";
  return targetId === viewerId ? "particular" : "fechado";
}

const showButton = (lang: Lang, id: string) =>
  new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(id).setLabel(texts(lang).showInChannel).setEmoji("📣").setStyle(ButtonStyle.Secondary),
  );

/** isPrivate: só a própria pessoa vai ver (aparecem as cartas especiais e o botão de mostrar). */
export async function profileMessage(lang: Lang, target: User, name: string, isPrivate: boolean) {
  const t = texts(lang);
  const [entries, profile] = await Promise.all([getCollection(target.id), getProfileSettings(target.id)]);
  const owned = new Map(entries.map((entry) => [entry.card.id, entry.quantity]));
  const total = activeCards().length;
  const showcase = profile.showcase.cardId ? getCard(profile.showcase.cardId) : undefined;
  const titleAlbum = catalog.albums.find((album) => rewardOf(album) === profile.title);
  const title = titleAlbum ? rewardTitle(titleAlbum) : profile.title === testReward.id ? testReward : null;

  const albumLines = catalog.albums.slice(0, 8).map((album) => {
    const have = album.cardIds.filter((id) => owned.has(id)).length;
    return `📒 ${pick(lang, album.title, album["title-en"])} · **${have}/${album.cardIds.length}**${album.cardIds.length === album.size && have === album.size ? " ✅" : ""}`;
  });

  const embed = new EmbedBuilder()
    .setColor(hexColor(findPiece("destaque", profile.look.destaque)?.color ?? backgroundColor(profile.banner, `#${brandColor.toString(16)}`)))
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
  const file = showcase ? await cardImageAttachment(showcase).catch(() => null) : null;
  if (file) embed.setImage(`attachment://${file.name}`);

  return {
    embeds: [embed],
    files: file ? [file] : [],
    components: [inventoryRow(lang), ...(isPrivate ? [showButton(lang, "mostrar/perfil")] : [])],
    allowedMentions: { users: [] },
  };
}

export async function collectionMessage(lang: Lang, target: User, page: number, isPrivate: boolean) {
  const t = texts(lang);
  // Carta especial só aparece para a própria pessoa.
  const entries = (await getCollection(target.id)).filter((entry) => isPrivate || !entry.card.special);
  const total = activeCards().length;
  // A lista do canal não tem as especiais, então pode ter menos páginas.
  const publicPages = Math.max(1, Math.ceil(entries.filter((entry) => !entry.card.special).length / pageSize));
  if (!entries.length) return { content: t.noCards(`${target}`), allowedMentions: { users: [] } };

  const pageCount = Math.ceil(entries.length / pageSize);
  if (page > pageCount) return { content: t.pageRange(pageCount) };

  const pageEntries = entries.slice((page - 1) * pageSize, page * pageSize);
  // Cartas tiradas do catálogo (active: false) aparecem na lista, mas não contam no progresso.
  const have = entries.filter((entry) => isObtainable(entry.card)).length;
  const percent = total ? Math.round((have / total) * 100) : 0;
  const copies = entries.reduce((sum, entry) => sum + entry.quantity, 0);
  const pageCards = pageEntries.map((entry) => entry.card);
  const counts = await getFavoriteCounts(pageCards.map((card) => card.id)).catch(() => new Map<string, number>());
  // O bucket é privado: as imagens vão anexadas à mensagem, não como link.
  const files = await Promise.all(pageCards.map((card) => cardImageAttachment(card).catch(() => null)));

  const rows = [...cardActionRows(lang, pageCards, counts), inventoryRow(lang)];
  return {
    content: [
      t.collectionHeader(`${target}`, have, total, percent) + (copies > entries.length ? t.withDuplicates(copies) : ""),
      pageCount > 1 ? t.page(page, pageCount) : null,
      t.seeFullInventory,
    ]
      .filter(Boolean)
      .join("\n"),
    embeds: pageEntries.map((entry, index) =>
      cardEmbed(lang, entry.card, { quantity: entry.quantity, attachmentName: files[index]?.name ?? undefined }),
    ),
    files: files.filter((file) => file !== null),
    // O Discord aceita no máximo 5 linhas de botões.
    components: isPrivate ? [...rows.slice(0, 4), showButton(lang, `mostrar/colecao/${Math.min(page, publicPages)}`)] : rows,
    allowedMentions: { users: [] },
  };
}
