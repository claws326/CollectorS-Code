import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  EmbedBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
  type APIActionRowComponent,
  type APIComponentInMessageActionRow,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Message,
} from "discord.js";
import { env } from "../../env.js";
import { albumOfCard, getCard, type Album, type CatalogCard } from "../../services/catalog.js";
import { count } from "../../services/historico.js";
import { cardsPerPack, PackError, type PackOwner } from "../../services/collection.js";
import { embedCardImage, embedImageWidth } from "../../services/marca.js";
import { fetchStorageFile } from "../../services/supabase.js";
import { nextMidnight } from "../../services/time.js";
import { langOf, pick, texts, type Lang } from "../i18n.js";
import { blankLine, fitLine, fixedLines, textWidth } from "../texto.js";

export const brandColor = 0x8b7bff;
export const inventoryButtonId = "inventory/abrir";
/** Botão das mensagens antigas (antes de "álbum" virar "inventory"). */
export const legacyInventoryButtonId = "album/abrir";
export const favoriteMenuId = "favorito/menu";
export const albumMenuId = "album/menu";

export function hexColor(hex: string) {
  return Number.parseInt(hex.replace("#", ""), 16);
}

type CardEmbedOptions = {
  position?: number;
  /**
   * Nome do arquivo anexado (GIF holo ou a carta, de cardImageAttachment).
   * O bucket de imagens é privado, então a imagem só aparece se for anexada à mensagem.
   */
  attachmentName?: string;
  /** false = mostra só o texto (usado durante a revelação). */
  withImage?: boolean;
  /** Quantas cópias a pessoa tem. No pacote (com position), 1 = carta nova. */
  quantity?: number;
};

function quantityText(lang: Lang, quantity: number | undefined, inPack: boolean) {
  const t = texts(lang);
  if (quantity === undefined) return null;
  if (inPack) return quantity === 1 ? t.newInPack : t.repeatedInPack(quantity);
  return t.youHave(quantity);
}

/** Linhas reservadas para a descrição da carta (o texto completo fica no inventory). */
const descriptionLines = 2;
/** Folga entre o texto e a borda, porque a largura das letras é aproximada. */
const maxTextWidth = embedImageWidth - 16;

/**
 * Embed de uma carta, sempre com as mesmas linhas e a mesma largura:
 * raridade e coleção, descrição, artista e rodapé. O que faltar vira linha vazia.
 */
export function cardEmbed(lang: Lang, card: CatalogCard, options: CardEmbedOptions = {}) {
  const t = texts(lang);
  const { position, attachmentName, withImage = true, quantity } = options;
  const footer = [
    position ? t.cardOf(position, cardsPerPack) : null,
    quantityText(lang, quantity, Boolean(position)),
    card.holo ? t.holographic : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const rarity = pick(lang, card.rarityInfo.name, card.rarityInfo["name-en"]) ?? "";
  const collection = card.collection
    ? fitLine(t.collection(card.collection), maxTextWidth - textWidth(`${rarity} · `, 15), 14)
    : null;

  const embed = new EmbedBuilder()
    .setColor(hexColor(card.rarityInfo.color))
    .setTitle(fitLine(`${card.rarityInfo.symbol}  ${card.name}`, maxTextWidth, 17))
    .setDescription(
      [
        `**${rarity}**${collection ? ` · *${collection}*` : ""}`,
        ...fixedLines(pick(lang, card.description, card["description-en"]) ?? "", descriptionLines, maxTextWidth, 14),
        card.artist ? fitLine(t.artist(card.artist), maxTextWidth, 14) : blankLine,
      ].join("\n"),
    )
    .setFooter({ text: footer || blankLine });

  if (withImage && attachmentName) {
    embed.setImage(`attachment://${attachmentName}`);
  }
  return embed;
}

/**
 * Imagem da carta como anexo da mensagem. O bucket é privado (proteção das artes), então o
 * Discord não recebe um link do Supabase: o bot baixa a imagem e envia uma cópia pequena,
 * feita por marca.ts (no chat, qualquer pessoa pode salvar).
 */
export async function cardImageAttachment(card: CatalogCard) {
  const file = await fetchStorageFile(card.imagePath);
  return new AttachmentBuilder(await embedCardImage(file.body), { name: `${card.id}.png` });
}

/** Dados de quem está usando o comando, para o pacote (nomes e servidor ficam no banco). */
export function packOwnerFrom(interaction: ChatInputCommandInteraction): PackOwner {
  const { user, member } = interaction;
  let displayName = user.globalName ?? user.username;
  if (member) {
    // GuildMember (servidor em cache) ou o objeto cru da API (bot instalado só no usuário).
    displayName = "displayName" in member ? member.displayName : (member.nick ?? displayName);
  }
  return {
    id: user.id,
    userName: user.username,
    displayName,
  };
}

export function hiddenCardEmbed(lang: Lang, position: number) {
  const t = texts(lang);
  return new EmbedBuilder()
    .setColor(0x2b2d3a)
    .setTitle("❔  ???")
    .setDescription([t.faceDown, ...Array<string>(descriptionLines + 1).fill(blankLine)].join("\n"))
    .setFooter({ text: t.cardOf(position, cardsPerPack) });
}

export function inventoryRow(lang: Lang) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(inventoryButtonId)
      .setStyle(ButtonStyle.Primary)
      .setEmoji("🎒")
      .setLabel(texts(lang).openInventory),
  );
}

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

function favoriteButtonLabel(card: CatalogCard, favorites: number) {
  return `${cut(card.name, 60)} · ${favorites}`;
}

// Sem idioma: o total aparece igual para todo mundo que vê a mensagem.
function favoriteOptionDescription(favorites: number) {
  return `⭐ ${favorites}`;
}

/**
 * Opções de cada carta: ⭐ favoritar (com o total ao lado) e 📒 ver o álbum dela.
 * Até 5 cartas viram botões; mais que isso, menus de seleção (limite de botões do Discord).
 */
export function cardActionRows(lang: Lang, cards: CatalogCard[], counts: Map<string, number>) {
  const t = texts(lang);
  const albums = [...new Map(cards.flatMap((card) => {
    const album = albumOfCard(card.id);
    return album ? [[album.id, album] as const] : [];
  })).values()];

  if (cards.length <= 5) {
    const rows = [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        cards.map((card) =>
          new ButtonBuilder()
            .setCustomId(`favorito/${card.id}`)
            .setStyle(ButtonStyle.Secondary)
            .setEmoji("⭐")
            .setLabel(favoriteButtonLabel(card, counts.get(card.id) ?? 0)),
        ),
      ),
    ];
    if (albums.length) {
      rows.push(
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          albums.slice(0, 5).map((album) =>
            new ButtonBuilder()
              .setCustomId(`album/ver/${album.id}`)
              .setStyle(ButtonStyle.Secondary)
              .setEmoji("📒")
              .setLabel(cut(t.albumButton(pick(lang, album.title, album["title-en"])), 80)),
          ),
        ),
      );
    }
    return rows;
  }

  const rows: ActionRowBuilder<StringSelectMenuBuilder>[] = [
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(favoriteMenuId)
        .setPlaceholder(t.favoritePlaceholder)
        .addOptions(
          cards.slice(0, 25).map((card) => ({
            label: cut(card.name, 100),
            value: card.id,
            emoji: "⭐",
            description: favoriteOptionDescription(counts.get(card.id) ?? 0),
          })),
        ),
    ),
  ];
  if (albums.length) {
    rows.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(albumMenuId)
          .setPlaceholder(t.albumPlaceholder)
          .addOptions(
            albums.slice(0, 25).map((album) => ({
              label: cut(pick(lang, album.title, album["title-en"]), 100),
              value: album.id,
              emoji: "📒",
              description: t.slots(album.size),
            })),
          ),
      ),
    );
  }
  return rows;
}

/** Atualiza o total de favoritos nos botões/menus de uma mensagem já enviada. */
export function refreshFavoriteRows(message: Message, counts: Map<string, number>) {
  return message.components.map((row) => {
    const json = row.toJSON() as APIActionRowComponent<APIComponentInMessageActionRow>;
    if (json.type !== ComponentType.ActionRow) return json;
    for (const component of json.components) {
      if (component.type === ComponentType.Button && "custom_id" in component && component.custom_id.startsWith("favorito/")) {
        const card = getCard(component.custom_id.slice("favorito/".length));
        if (card) component.label = favoriteButtonLabel(card, counts.get(card.id) ?? 0);
      }
      if (component.type === ComponentType.StringSelect && component.custom_id === favoriteMenuId) {
        for (const option of component.options) {
          option.description = favoriteOptionDescription(counts.get(option.value) ?? 0);
        }
      }
    }
    return json;
  });
}

/** Ids das cartas com botão/menu de favorito numa mensagem. */
export function favoriteCardIds(message: Message) {
  const ids: string[] = [];
  for (const row of message.components) {
    const json = row.toJSON() as APIActionRowComponent<APIComponentInMessageActionRow>;
    if (json.type !== ComponentType.ActionRow) continue;
    for (const component of json.components) {
      if (component.type === ComponentType.Button && "custom_id" in component && component.custom_id.startsWith("favorito/")) {
        ids.push(component.custom_id.slice("favorito/".length));
      }
      if (component.type === ComponentType.StringSelect && component.custom_id === favoriteMenuId) {
        ids.push(...component.options.map((option) => option.value));
      }
    }
  }
  return ids;
}

/** Resumo de um álbum para quem pediu: vagas, cartas que tem, que faltam e "em breve". */
export function albumEmbed(lang: Lang, album: Album, owned: Map<string, number>) {
  const t = texts(lang);
  const have = album.cardIds.filter((id) => owned.has(id)).length;
  const lines: string[] = [];
  for (let index = 0; index < album.size; index++) {
    const number = `\`#${String(index + 1).padStart(2, "0")}\``;
    const id = album.cardIds[index];
    const card = id ? getCard(id) : undefined;
    if (!card) lines.push(`${number} ⬜ ${t.comingSoon}`);
    else if (owned.has(card.id)) {
      const quantity = owned.get(card.id)!;
      lines.push(`${number} ✅ ${card.rarityInfo.symbol} ${card.name}${quantity > 1 ? ` ×${quantity}` : ""}`);
    } else lines.push(`${number} ❔ ???`);
  }

  let list = "";
  for (const [index, line] of lines.entries()) {
    if (list.length + line.length > 3500) {
      list += `\n${t.moreSlots(lines.length - index)}`;
      break;
    }
    list += (list ? "\n" : "") + line;
  }

  return new EmbedBuilder()
    .setColor(brandColor)
    .setTitle(`📒  ${pick(lang, album.title, album["title-en"])}`)
    .setDescription([pick(lang, album.description, album["description-en"]), t.albumCards(have, album.cardIds.length, album.size - album.cardIds.length), "", list].filter((part) => part !== undefined).join("\n"))
    .setFooter({ text: t.albumFooter });
}

export function nextPackTimestamp() {
  const seconds = Math.floor(nextMidnight(env.PACK_TIME_ZONE).getTime() / 1000);
  return `<t:${seconds}:R>`;
}

/** Abre a Activity (inventory). Se as Activities não estiverem ativas no app, explica o motivo. */
export async function launchInventory(interaction: ChatInputCommandInteraction | ButtonInteraction) {
  try {
    await interaction.launchActivity();
  } catch (error) {
    console.error("Não consegui abrir a Activity:", error);
    count({ app_tentativa: 1, app_erro: 1 });
    const content = texts(langOf(interaction)).launchError;
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp({ content, flags: MessageFlags.Ephemeral }).catch(() => null);
    } else {
      await interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => null);
    }
  }
}

export async function replyWithCommandError(
  interaction: ChatInputCommandInteraction,
  error: unknown,
) {
  const t = texts(langOf(interaction));
  let content = t.genericError;

  if (error instanceof PackError && error.code === "PACK_ALREADY_OPENED") {
    content = t.packAlreadyOpened(nextPackTimestamp());
  } else if (error instanceof PackError && error.code === "NOT_ENOUGH_NEW_CARDS") {
    content = t.notEnoughCards;
  } else {
    console.error(`Erro no comando /${interaction.commandName}:`, error);
  }

  if (interaction.deferred || interaction.replied) {
    await interaction.editReply({ content, embeds: [], files: [], components: [] });
    return;
  }

  await interaction.reply({ content, flags: MessageFlags.Ephemeral });
}
