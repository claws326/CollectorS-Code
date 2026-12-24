// Textos do bot em português (pt-BR) e inglês.
// O idioma segue o Discord de quem usou o comando (interaction.locale):
// português → pt-BR; qualquer outro idioma → inglês.
// Para adicionar um texto: crie a chave nos DOIS idiomas (o TypeScript avisa se faltar).

export type Lang = "pt" | "en";

export function langOf(interaction: { locale?: string | null }): Lang {
  return interaction.locale?.toLowerCase().startsWith("pt") ? "pt" : "en";
}

/** Conteúdo do catálogo no idioma: a versão em inglês (campos "-en") quando existir. */
export function pick(lang: Lang, pt: string, en: string | undefined | null): string;
export function pick(lang: Lang, pt: string | undefined, en: string | undefined | null): string | undefined;
export function pick(lang: Lang, pt: string | undefined, en: string | undefined | null) {
  return lang === "en" && en ? en : pt;
}

/** Tradução de nome/descrição de comando para quem usa o Discord em inglês. */
export function english(text: string) {
  return { "en-US": text, "en-GB": text };
}

const pt = {
  // cartas
  newInPack: "🆕 Nova!",
  repeatedInPack: (quantity: number) => `🔁 Repetida (×${quantity})`,
  youHave: (quantity: number) => `Você tem ×${quantity}`,
  holographic: "✨ Holográfica",
  collection: (name: string) => `Coleção: ${name}`,
  artist: (name: string) => `🎨 Artista: ${name}`,
  cardOf: (position: number, total: number) => `Carta ${position} de ${total}`,
  faceDown: "Carta virada para baixo…",

  // botões e menus
  openInventory: "Abrir inventory",
  albumButton: (title: string) => `Álbum: ${title}`,
  favoritePlaceholder: "⭐ Favoritar ou desfavoritar uma carta",
  albumPlaceholder: "📒 Ver o álbum de uma carta",
  slots: (count: number) => `${count} vagas`,

  // álbum
  comingSoon: "*Em breve*",
  moreSlots: (count: number) => `… e mais ${count} vagas. Veja tudo no inventory.`,
  albumCards: (have: number, total: number, soon: number) => `**${have}/${total}** cartas${soon ? ` (+${soon} em breve)` : ""}`,
  albumFooter: "Arrume os álbuns do seu jeito no seu perfil, dentro do inventory.",
  albumGone: "Esse álbum não existe mais.",
  albumError: "Não consegui abrir o álbum. Tente de novo em instantes.",

  // favoritos
  cardGone: "Essa carta não existe mais no catálogo.",
  onlyOwnedFavorite: (name: string) => `Você só pode favoritar cartas que tem. Abra pacotes para encontrar **${name}**!`,
  favoriteError: "Não consegui atualizar seus favoritos. Tente de novo em instantes.",
  people: (count: number) => (count === 1 ? "1 pessoa favoritou" : `${count} pessoas favoritaram`),
  favoriteAdded: (name: string, people: string) => `⭐ **${name}** entrou nos seus favoritos. (${people})`,
  favoriteRemoved: (name: string, people: string) => `☆ **${name}** saiu dos seus favoritos. (${people})`,

  // erros gerais
  launchError: "Não consegui abrir suas cartas agora. Tente de novo em instantes.",
  genericError: "Tive um problema ao acessar a coleção. Tente de novo em instantes.",
  packAlreadyOpened: (when: string) => `Você não tem pacotes agora. O próximo chega ${when}.`,
  notEnoughCards: "Os pacotes ainda não estão prontos. O seu continua guardado.",

  // /pacote
  packShown: (user: string) => `${user} abriu este pacote!`,
  packOpening: (user: string) => `${user} está abrindo um pacote…`,
  packShakes: "O pacote treme… e se abre!",
  packOpenedMore: (user: string, count: number) =>
    `${user}, seu pacote foi aberto! Você ainda tem ${count} pacote${count === 1 ? "" : "s"}.`,
  summaryNew: (count: number) => `🆕 ${count} carta${count === 1 ? " nova" : "s novas"}`,
  summaryBar: (points: number, goal: number) => `🔁 Repetidas: ${points} de ${goal}`,
  summaryBarFull: (target: string | null) => (target ? `🔁 Barra cheia: pegue **${target}** no inventory` : "🔁 Barra cheia: escolha sua carta no inventory"),
  summaryBarSaved: "🔁 Barra cheia, guardada para as próximas cartas",
  summaryDone: (name: string) => `🏅 Coleção completa: ${name}. O prêmio está no seu perfil.`,
  summaryAlbum: (name: string, have: number, total: number) => `📒 ${name}: ${have} de ${total}`,
  packOpened: (user: string, when: string) => `${user}, seu pacote foi aberto! Próximo pacote ${when}.`,

  // /colecao
  noCards: (user: string) => `${user} ainda não tem cartas. O primeiro pacote abre com /pacote.`,
  pageRange: (count: number) =>
    `Essa coleção tem ${count} página${count === 1 ? "" : "s"}. Escolha uma página entre 1 e ${count}.`,
  collectionHeader: (user: string, have: number, total: number, percent: number) =>
    `📖 Coleção de ${user} · **${have}/${total}** cartas (${percent}%)`,
  withDuplicates: (copies: number) => ` · ${copies} no total, contando repetidas`,
  page: (page: number, count: number) => `Página ${page} de ${count}`,
  seeFullInventory: "Veja o inventory completo, com as cartas que faltam, os álbuns e o efeito holográfico, no botão abaixo.",

  // /perfil
  profileOf: (name: string) => `Perfil de ${name}`,
  bannerOf: (name: string) => `Banner de ${name}`,
  displayOf: (name: string) => `Display de ${name}`,
  displayEmpty: "Esse Display ainda não tem cartas para mostrar.",
  profileNotFound: (name: string) => `Não achei um perfil aberto com o nome “${name}”. Confira o nome de usuário ou use a menção (@).`,
  needsName: "Diga de quem: escolha a pessoa em “usuario” ou escreva o nome em “nome”.",
  title: (name: string) => `🏅 ${name}`,
  inCollection: (have: number, total: number) => `📖 **${have}/${total}** cartas na coleção`,
  featured: (card: string) => `🖼️ Em destaque: **${card}**`,
  profileFooter: "Veja o perfil completo, com o mostruário e os álbuns, no inventory.",

  // privacidade
  showInChannel: "Mostrar no canal",
  profileClosed: "🔒 Esse perfil está fechado. Só a própria pessoa pode abrir, em Configurações, no inventory.",
  notReady: "Essa função ainda não está disponível.",
  deleteAsk:
    "**Apagar seus dados?**\nIsso apaga suas cartas, repetidas, barra, favoritos, álbuns, prêmios, perfil e histórico. **Não tem como desfazer.**",
  deleteConfirm: "Apagar tudo",
  deleteCancel: "Manter meus dados",
  deleteDone: "Pronto, seus dados foram apagados.",
  deleteKept: "Nada foi apagado.",
  deleteError: "Não consegui apagar agora, e nada mudou. Tente de novo em instantes.",

  // /figurinha
  stickerNotFound: "Não encontrei uma carta com esse nome. Confira /colecao e tente novamente.",
  stickerLocked: "Você ainda não desbloqueou essa carta.",
  stickerMissing: "Essa carta ainda não tem figurinha.",
  stickerChannel: "Não consigo enviar a figurinha neste canal.",
  stickerUnlocked: (user: string, card: string) => `${user} desbloqueou a figurinha **${card}**!`,
  stickerSent: (card: string) => `Figurinha **${card}** enviada no canal.`,
};

type Messages = typeof pt;

const en: Messages = {
  newInPack: "🆕 New!",
  repeatedInPack: (quantity) => `🔁 Duplicate (×${quantity})`,
  youHave: (quantity) => `You have ×${quantity}`,
  holographic: "✨ Holographic",
  collection: (name) => `Collection: ${name}`,
  artist: (name) => `🎨 Artist: ${name}`,
  cardOf: (position, total) => `Card ${position} of ${total}`,
  faceDown: "Face-down card…",

  openInventory: "Open inventory",
  albumButton: (title) => `Album: ${title}`,
  favoritePlaceholder: "⭐ Favorite or unfavorite a card",
  albumPlaceholder: "📒 See a card's album",
  slots: (count) => `${count} slots`,

  comingSoon: "*Coming soon*",
  moreSlots: (count) => `… and ${count} more slots. See everything in the inventory.`,
  albumCards: (have, total, soon) => `**${have}/${total}** cards${soon ? ` (+${soon} coming soon)` : ""}`,
  albumFooter: "Arrange your albums your way on your profile, in the inventory.",
  albumGone: "This album no longer exists.",
  albumError: "Couldn't open the album. Please try again shortly.",

  cardGone: "This card is no longer in the catalog.",
  onlyOwnedFavorite: (name) => `You can only favorite cards you own. Open packs to find **${name}**!`,
  favoriteError: "Couldn't update your favorites. Please try again shortly.",
  people: (count) => (count === 1 ? "1 person favorited" : `${count} people favorited`),
  favoriteAdded: (name, people) => `⭐ **${name}** was added to your favorites. (${people})`,
  favoriteRemoved: (name, people) => `☆ **${name}** was removed from your favorites. (${people})`,

  launchError: "Couldn't open your cards right now. Please try again shortly.",
  genericError: "I had a problem accessing the collection. Please try again shortly.",
  packAlreadyOpened: (when) => `You don't have any packs right now. The next one arrives ${when}.`,
  notEnoughCards: "Packs aren't ready yet. Yours is still saved.",

  packShown: (user) => `${user} opened this pack!`,
  packOpening: (user) => `${user} is opening a pack…`,
  packShakes: "The pack shakes… and opens!",
  packOpenedMore: (user, count) => `${user}, your pack is open! You still have ${count} pack${count === 1 ? "" : "s"}.`,
  summaryNew: (count) => `🆕 ${count} new card${count === 1 ? "" : "s"}`,
  summaryBar: (points, goal) => `🔁 Duplicates: ${points} of ${goal}`,
  summaryBarFull: (target) => (target ? `🔁 Bar full: get **${target}** in the inventory` : "🔁 Bar full: choose your card in the inventory"),
  summaryBarSaved: "🔁 Bar full, saved for the next cards",
  summaryDone: (name) => `🏅 Collection complete: ${name}. Your reward is on your profile.`,
  summaryAlbum: (name, have, total) => `📒 ${name}: ${have} of ${total}`,
  packOpened: (user, when) => `${user}, your pack is open! Next pack ${when}.`,

  noCards: (user) => `${user} doesn't have any cards yet. The first pack opens with /pack.`,
  pageRange: (count) => `This collection has ${count} page${count === 1 ? "" : "s"}. Choose a page between 1 and ${count}.`,
  collectionHeader: (user, have, total, percent) => `📖 ${user}'s collection · **${have}/${total}** cards (${percent}%)`,
  withDuplicates: (copies) => ` · ${copies} in total, counting duplicates`,
  page: (page, count) => `Page ${page} of ${count}`,
  seeFullInventory: "See the full inventory, with missing cards, albums and the holographic effect, using the button below.",

  profileOf: (name) => `${name}'s profile`,
  bannerOf: (name) => `${name}'s banner`,
  displayOf: (name) => `${name}'s display`,
  displayEmpty: "This display has no cards to show yet.",
  profileNotFound: (name) => `I couldn't find an open profile named “${name}”. Check the username or use a mention (@).`,
  needsName: "Say whose: pick the person in “user” or type the name in “name”.",
  title: (name) => `🏅 ${name}`,
  inCollection: (have, total) => `📖 **${have}/${total}** cards in the collection`,
  featured: (card) => `🖼️ Featured: **${card}**`,
  profileFooter: "See the full profile, with the showcase and albums, in the inventory.",

  showInChannel: "Show in channel",
  profileClosed: "🔒 This profile is private. Only its owner can open it, in Settings, in the inventory.",
  notReady: "This feature isn't available yet.",
  deleteAsk:
    "**Delete your data?**\nThis deletes your cards, duplicates, bar, favorites, albums, rewards, profile and history. **It can't be undone.**",
  deleteConfirm: "Delete everything",
  deleteCancel: "Keep my data",
  deleteDone: "Done, your data was deleted.",
  deleteKept: "Nothing was deleted.",
  deleteError: "Couldn't delete right now, and nothing changed. Please try again shortly.",

  stickerNotFound: "I couldn't find a card with that name. Check /collection and try again.",
  stickerLocked: "You haven't unlocked this card yet.",
  stickerMissing: "This card doesn't have a sticker yet.",
  stickerChannel: "I can't send the sticker in this channel.",
  stickerUnlocked: (user, card) => `${user} unlocked the **${card}** sticker!`,
  stickerSent: (card) => `Sticker **${card}** sent to the channel.`,
};

const messages: Record<Lang, Messages> = { pt, en };

export function texts(lang: Lang): Messages {
  return messages[lang];
}
