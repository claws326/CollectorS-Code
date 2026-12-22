// Textos da página / Activity em português (pt-BR) e inglês.
// O idioma começa pelo do navegador e pode ser trocado no botão PT/EN (canto da tela).
// Para adicionar um texto: crie a chave nos DOIS idiomas (o TypeScript avisa se faltar).

export type Lang = "pt" | "en";

const langKey = "sonaria.lang";

function detect(): Lang {
  try {
    const saved = localStorage.getItem(langKey);
    if (saved === "pt" || saved === "en") return saved;
  } catch {
    // sem armazenamento
  }
  return navigator.language.toLowerCase().startsWith("pt") ? "pt" : "en";
}

let current: Lang = detect();

export function getLang() {
  return current;
}

/** Locale para datas e números. */
export function locale() {
  return current === "pt" ? "pt-BR" : "en-US";
}

export function setLang(lang: Lang) {
  current = lang;
  document.documentElement.lang = locale();
  try {
    localStorage.setItem(langKey, lang);
  } catch {
    // vale só até fechar
  }
}
document.documentElement.lang = locale();

/** Conteúdo do catálogo no idioma atual: a versão em inglês quando existir. */
export function pick<T extends string | null>(pt: T, en: string | null | undefined): T | string {
  return current === "en" && en ? en : pt;
}

const people = (count: number, lang: Lang) =>
  lang === "pt"
    ? `${count} ${count === 1 ? "pessoa favoritou" : "pessoas favoritaram"}`
    : `${count} ${count === 1 ? "person favorited" : "people favorited"}`;

const pt = {
  fanNotice: "Projeto de fã, sem ligação com a Sonar Studios nem com o Creatures of Sonaria.",
  close: "Fechar",
  goHome: "Ir para o inventory",
  openMenu: "Abrir menu",
  themeTo: (light: boolean): string => (light ? "Mudar para a interface clara" : "Mudar para a interface escura"),
  themeTitle: (light: boolean): string => (light ? "Interface clara" : "Interface escura"),

  // telas iniciais
  login: "Entrar com Discord",
  loginText: "Entre com sua conta do Discord para ver seu inventory e abrir seus pacotes.",
  loginTextDiscord: "Abra o inventory pelo Discord com o comando /inventory.",
  loading: "Carregando o inventory…",
  loadError: "Não consegui abrir o inventory",
  checkConnection: "Verifique sua conexão e tente novamente.",
  retry: "Tentar de novo",

  // menu
  menuInventory: "🎒 Inventory",
  menuProfile: "👤 Perfil",
  menuAlbums: "📒 Álbuns",
  menuSearch: "🔎 Procurar pessoas",
  menuSettings: "⚙️ Configurações",
  signOut: "Sair",

  // procurar pessoas
  searchTitle: "Procurar pessoas",
  searchPlaceholder: "Nome ou @usuário…",
  searchMin: "Digite pelo menos 2 letras.",
  searching: "Procurando…",
  nobody: "Ninguém encontrado.",
  searchError: "Não consegui procurar.",

  // perfil (carregamento)
  profileError: "Não consegui abrir o perfil.",
  backToInventory: "Voltar ao inventory",
  loadingProfile: "Carregando perfil…",

  // pacote
  dailyPack: "Seus pacotes",
  openDaily: "Abrir pacote",
  packOpened: "Sem pacotes agora",
  packsStored: (count: number, max: number) => `Você tem ${count} pacote${count === 1 ? "" : "s"}. Eles juntam até ${max}, sem pressa.`,
  packTest: "Modo de teste: abra quantos quiser.",
  chances: "Chances por carta",
  chancesHint: "Cada carta do pacote sorteia primeiro a raridade e depois a carta. Dentro da raridade, as que você ainda não tem saem 3 vezes mais fácil. As cartas de um pacote nunca se repetem entre si.",
  cardsWaiting: (count: number) => `${count} cartas esperando por você.`,
  nextPackIn: "Próximo pacote amanhã. Eles ficam guardados por você, até 7.",
  tapToOpen: "Toque no pacote para abrir",
  openPack: "Abrir pacote",
  opening: "Abrindo…",
  packError: "Não consegui abrir o pacote.",
  tapEach: "Toque em cada carta para virar",
  seeInInventory: "Ver no inventory",
  reveal: (n: number) => `Revelar carta ${n}`,
  newCard: "Nova!",
  repeated: (quantity: number) => `Repetida · ×${quantity}`,
  addedToInventory: "Cartas adicionadas ao seu inventory!",

  summaryNew: (count: number) => `🆕 ${count} carta${count === 1 ? " nova" : "s novas"}`,
  summaryBar: (points: number, goal: number) => `🔁 Repetidas: ${points} de ${goal}`,
  summaryAlbum: (name: string, have: number, total: number) => `📒 ${name}: ${have} de ${total}`,
  summaryDone: (name: string) => `🏅 Coleção completa: ${name}. O prêmio está no seu perfil.`,

  // repetidas
  barTitle: "Suas repetidas",
  barLabel: "Barra das repetidas",
  barCount: (points: number, goal: number) => `${points} de ${goal}`,
  barHint: "Carta repetida enche a barra. Barra cheia, você ganha a carta que escolheu.",
  barExtra: (extra: number) => `Mais ${extra} já ${extra === 1 ? "conta" : "contam"} para a próxima.`,
  barComplete: "Você tem todas as cartas. A barra fica guardada para as próximas.",
  chooseTarget: "Escolher carta",
  changeTarget: "Trocar escolha",
  target: (name: string) => `Você quer: ${name}`,
  noTarget: "Você ainda não escolheu uma carta.",
  targetHint: "Escolha entre as cartas que faltam. A arte continua secreta até você ganhar.",
  getCard: "Pegar minha carta",
  redeemError: "Não consegui trocar os pontos.",
  wantCard: "🎯 Quero esta carta",
  wantedCard: "🎯 Escolhida",

  // filtros e grade
  filters: "Filtros",
  all: "Todas",
  favoritesFilter: (count: number) => `★ Favoritas (${count})`,
  ownedFilter: "Tenho",
  missingFilter: "Faltam",
  noFavorites: "Você ainda não favoritou nenhuma carta. Abra uma carta e toque na ☆.",
  emptyFilter: "Nenhuma carta neste filtro.",
  missingCard: (n: number) => `Carta ${n} não obtida`,
  youHave: (quantity: number) => `Você tem ${quantity}`,
  favorite: "Favorita",
  notObtained: "Carta ainda não obtida",

  // detalhe
  addFavorite: "Favoritar",
  removeFavorite: "Tirar dos favoritos",
  favPeople: (count: number) => people(count, "pt"),
  onlyOwnedFavorite: "Você só pode favoritar cartas que tem",
  addedFavorite: "Adicionada aos favoritos.",
  removedFavorite: "Removida dos favoritos.",
  favoriteError: "Não consegui atualizar os favoritos.",
  seeAlbum: (name: string) => `Ver álbum: ${name}`,
  unknownCard: "Carta desconhecida",
  collection: (name: string) => `Coleção: ${name}`,
  holographic: "✨ Holográfica",
  artist: (name: string) => `Artista: ${name}`,
  copies: (quantity: number, date: string) => `Você tem ${quantity} cópias. Primeira obtida em ${date}.`,
  obtained: (date: string) => `Obtida em ${date}.`,
  notOwned: "Você ainda não tem esta carta. Abra pacotes para encontrá-la!",
  holoHint: "Mova o mouse ou o celular sobre a carta para ver o brilho.",

  // álbuns
  albumSlots: (title: string) => `Vagas do álbum ${title}`,
  slotMissing: (n: string) => `Vaga ${n}: carta não obtida`,
  slotSoon: (n: string) => `Vaga ${n}: em breve`,
  comingSoon: "Em breve",
  arrange: "✏️ Arrumar",
  background: "🎨 Fundo",
  autoArrange: "Organizar automaticamente",
  cancel: "Cancelar",
  save: "Salvar",
  arrangeHint:
    "Arraste as cartas para mudar de lugar e puxe o canto ↘ para mudar o tamanho. No teclado: setas movem, + e − mudam o tamanho.",
  saving: "Salvando…",
  arrangementSaved: "Arrumação salva!",
  saveError: "Não consegui salvar.",
  backToAlbums: "← Álbuns",
  albumLabel: "Álbum",
  albumProgress: (have: number, size: number) => `${have} de ${size} cartas`,
  soonCount: (count: number) => `+${count} em breve`,
  rewardTitle: "Prêmio por completar",
  rewardText: (name: string, weather: boolean) => `Título “${name}”${weather ? " e chuva de doces no mostruário" : ""}.`,
  rewardSoon: "Libera quando todas as vagas tiverem carta e você completar.",
  rewardEarned: "Você ganhou. É seu para sempre, mesmo se entrarem cartas novas.",
  useTitle: "Usar título",
  removeTitle: "Tirar título",
  weatherOff: "Parar chuva",
  weatherOn: "Ligar chuva",
  noAlbums: "Ainda não há álbuns. Eles aparecem aqui quando forem adicionados ao catálogo.",

  // perfil
  bannerTitle: "Banner do perfil",
  photoTitle: "Foto do perfil",
  defaultOption: "Padrão",
  discordPhoto: "Foto do Discord",
  bannerButton: "🎨 Banner",
  photoButton: "🖼️ Foto",
  cardsCount: (owned: number, total: number) => `📖 ${owned}/${total} cartas`,
  display: "Display",
  albumsSection: "Álbuns",
  albumBackground: (title: string) => `Fundo do álbum ${title}`,
  showcaseEmptyMe: "Escolha uma carta para mostrar no seu perfil.",
  showcaseEmptyOther: "Nenhuma carta em exibição.",
  chooseCard: "🃏 Escolher carta",
  changeCard: "🃏 Trocar carta",
  showcaseBackground: "Fundo do mostruário",
  removeCard: "Tirar carta",
  viewCard: (name: string) => `Ver ${name}`,
  pickCardTitle: "Carta do mostruário",
  searchCard: "Procurar carta…",
  noCardWithName: "Nenhuma carta com esse nome.",
  noCardsYet: "Você ainda não tem cartas. Abra um pacote!",

  // configurações
  settings: "Configurações",
  language: "Idioma",
  languageHint: "Idioma de toda a interface. Fica salvo neste aparelho.",
  langPt: "Português (Brasil)",
  langEn: "English",

  privacy: "Quem vê meu perfil",
  privacyHint: "Vale para o perfil, os álbuns e a coleção, aqui e no Discord.",
  privacyClosed: "🔒 Só eu",
  privacyClosedHint: "Ninguém acha você na busca nem vê suas cartas.",
  privacyOpen: "🌎 Todo mundo",
  privacyOpenHint: "Quem usa a plataforma pode achar você pelo nome e ver suas cartas.",
  profileClosedBadge: "🔒 Só você vê este perfil",
  profileOpenBadge: "🌎 Perfil aberto",
  myData: "Meus dados",
  myDataHint: "Apaga suas cartas, repetidas, pontos, favoritos, álbuns, prêmios, perfil e histórico. Não tem como desfazer.",
  deleteData: "Apagar meus dados",
  deleteTitle: "Apagar tudo mesmo?",
  deleteWord: "APAGAR",
  deleteType: (word: string) => `Para confirmar, escreva ${word}:`,
  deleteNow: "Apagar tudo",
  deleting: "Apagando…",
  deleteDone: "Seus dados foram apagados",
  deleteDoneText: "Não guardamos mais nada sobre você. Se quiser, dá para começar uma coleção nova do zero.",
  startOver: "Começar do zero",
  deleteError: "Não consegui apagar, e nada mudou.",

  // fundos
  readyBackgrounds: "Fundos prontos",
  customColor: "Cor personalizada",
  chooseColor: "Escolher cor",
  hexColor: "Cor em hexadecimal (#rrggbb)",
  useColor: "Usar esta cor",
  colorFormat: "Use uma cor no formato #rrggbb.",
};

type Messages = typeof pt;

const en: Messages = {
  fanNotice: "Fan project, not affiliated with Sonar Studios or Creatures of Sonaria.",
  close: "Close",
  goHome: "Go to inventory",
  openMenu: "Open menu",
  themeTo: (light) => (light ? "Switch to light interface" : "Switch to dark interface"),
  themeTitle: (light) => (light ? "Light interface" : "Dark interface"),

  login: "Sign in with Discord",
  loginText: "Sign in with your Discord account to see your inventory and open your packs.",
  loginTextDiscord: "Open the inventory in Discord with the /inventory command.",
  loading: "Loading inventory…",
  loadError: "Couldn't open the inventory",
  checkConnection: "Check your connection and try again.",
  retry: "Try again",

  menuInventory: "🎒 Inventory",
  menuProfile: "👤 Profile",
  menuAlbums: "📒 Albums",
  menuSearch: "🔎 Find people",
  menuSettings: "⚙️ Settings",
  signOut: "Sign out",

  searchTitle: "Find people",
  searchPlaceholder: "Name or @username…",
  searchMin: "Type at least 2 letters.",
  searching: "Searching…",
  nobody: "No one found.",
  searchError: "Couldn't search.",

  profileError: "Couldn't open the profile.",
  backToInventory: "Back to inventory",
  loadingProfile: "Loading profile…",

  dailyPack: "Your packs",
  openDaily: "Open pack",
  packOpened: "No packs right now",
  packsStored: (count, max) => `You have ${count} pack${count === 1 ? "" : "s"}. They stack up to ${max}, no rush.`,
  packTest: "Test mode: open as many as you like.",
  chances: "Odds per card",
  chancesHint: "Each card in the pack first draws a rarity, then a card. Within a rarity, cards you don't have yet are 3 times more likely. A pack never has the same card twice.",
  cardsWaiting: (count) => `${count} cards waiting for you.`,
  nextPackIn: "Next pack tomorrow. They're saved for you, up to 7.",
  tapToOpen: "Tap the pack to open it",
  openPack: "Open pack",
  opening: "Opening…",
  packError: "Couldn't open the pack.",
  tapEach: "Tap each card to flip it",
  seeInInventory: "See in inventory",
  reveal: (n) => `Reveal card ${n}`,
  newCard: "New!",
  repeated: (quantity) => `Duplicate · ×${quantity}`,
  addedToInventory: "Cards added to your inventory!",

  summaryNew: (count) => `🆕 ${count} new card${count === 1 ? "" : "s"}`,
  summaryBar: (points, goal) => `🔁 Duplicates: ${points} of ${goal}`,
  summaryAlbum: (name, have, total) => `📒 ${name}: ${have} of ${total}`,
  summaryDone: (name) => `🏅 Collection complete: ${name}. Your reward is on your profile.`,

  barTitle: "Your duplicates",
  barLabel: "Duplicates bar",
  barCount: (points, goal) => `${points} of ${goal}`,
  barHint: "Duplicate cards fill the bar. When it's full, you get the card you chose.",
  barExtra: (extra) => `${extra} more already count${extra === 1 ? "s" : ""} toward the next one.`,
  barComplete: "You have every card. The bar is saved for the next ones.",
  chooseTarget: "Choose card",
  changeTarget: "Change choice",
  target: (name) => `You want: ${name}`,
  noTarget: "You haven't chosen a card yet.",
  targetHint: "Choose from the cards you're missing. The art stays secret until you get it.",
  getCard: "Get my card",
  redeemError: "Couldn't trade your points.",
  wantCard: "🎯 I want this card",
  wantedCard: "🎯 Chosen",

  filters: "Filters",
  all: "All",
  favoritesFilter: (count) => `★ Favorites (${count})`,
  ownedFilter: "Owned",
  missingFilter: "Missing",
  noFavorites: "You haven't favorited any card yet. Open a card and tap the ☆.",
  emptyFilter: "No cards in this filter.",
  missingCard: (n) => `Card ${n} not obtained`,
  youHave: (quantity) => `You have ${quantity}`,
  favorite: "Favorite",
  notObtained: "Card not obtained yet",

  addFavorite: "Favorite",
  removeFavorite: "Remove from favorites",
  favPeople: (count) => people(count, "en"),
  onlyOwnedFavorite: "You can only favorite cards you own",
  addedFavorite: "Added to favorites.",
  removedFavorite: "Removed from favorites.",
  favoriteError: "Couldn't update your favorites.",
  seeAlbum: (name) => `See album: ${name}`,
  unknownCard: "Unknown card",
  collection: (name) => `Collection: ${name}`,
  holographic: "✨ Holographic",
  artist: (name) => `Artist: ${name}`,
  copies: (quantity, date) => `You have ${quantity} copies. First obtained on ${date}.`,
  obtained: (date) => `Obtained on ${date}.`,
  notOwned: "You don't have this card yet. Open packs to find it!",
  holoHint: "Move the mouse or your phone over the card to see it shine.",

  albumSlots: (title) => `Slots of album ${title}`,
  slotMissing: (n) => `Slot ${n}: card not obtained`,
  slotSoon: (n) => `Slot ${n}: coming soon`,
  comingSoon: "Coming soon",
  arrange: "✏️ Arrange",
  background: "🎨 Background",
  autoArrange: "Arrange automatically",
  cancel: "Cancel",
  save: "Save",
  arrangeHint: "Drag the cards to move them and pull the ↘ corner to resize. Keyboard: arrows move, + and − resize.",
  saving: "Saving…",
  arrangementSaved: "Arrangement saved!",
  saveError: "Couldn't save.",
  backToAlbums: "← Albums",
  albumLabel: "Album",
  albumProgress: (have, size) => `${have} of ${size} cards`,
  soonCount: (count) => `+${count} coming soon`,
  rewardTitle: "Completion reward",
  rewardText: (name, weather) => `Title “${name}”${weather ? " and candy rain in your showcase" : ""}.`,
  rewardSoon: "Unlocks when every slot has a card and you complete it.",
  rewardEarned: "You earned it. It's yours forever, even if new cards are added.",
  useTitle: "Use title",
  removeTitle: "Remove title",
  weatherOff: "Stop rain",
  weatherOn: "Start rain",
  noAlbums: "There are no albums yet. They show up here when added to the catalog.",

  bannerTitle: "Profile banner",
  photoTitle: "Profile picture",
  defaultOption: "Default",
  discordPhoto: "Discord picture",
  bannerButton: "🎨 Banner",
  photoButton: "🖼️ Picture",
  cardsCount: (owned, total) => `📖 ${owned}/${total} cards`,
  display: "Display",
  albumsSection: "Albums",
  albumBackground: (title) => `Background of album ${title}`,
  showcaseEmptyMe: "Choose a card to show on your profile.",
  showcaseEmptyOther: "No card on display.",
  chooseCard: "🃏 Choose card",
  changeCard: "🃏 Change card",
  showcaseBackground: "Showcase background",
  removeCard: "Remove card",
  viewCard: (name) => `View ${name}`,
  pickCardTitle: "Showcase card",
  searchCard: "Search card…",
  noCardWithName: "No card with that name.",
  noCardsYet: "You don't have any cards yet. Open a pack!",

  settings: "Settings",
  language: "Language",
  languageHint: "Language of the whole interface. Saved on this device.",
  langPt: "Português (Brasil)",
  langEn: "English",

  privacy: "Who can see my profile",
  privacyHint: "Applies to your profile, albums and collection, here and on Discord.",
  privacyClosed: "🔒 Only me",
  privacyClosedHint: "No one can find you in search or see your cards.",
  privacyOpen: "🌎 Everyone",
  privacyOpenHint: "People on the platform can find you by name and see your cards.",
  profileClosedBadge: "🔒 Only you can see this profile",
  profileOpenBadge: "🌎 Public profile",
  myData: "My data",
  myDataHint: "Deletes your cards, duplicates, points, favorites, albums, rewards, profile and history. It can't be undone.",
  deleteData: "Delete my data",
  deleteTitle: "Really delete everything?",
  deleteWord: "DELETE",
  deleteType: (word) => `To confirm, type ${word}:`,
  deleteNow: "Delete everything",
  deleting: "Deleting…",
  deleteDone: "Your data was deleted",
  deleteDoneText: "We no longer store anything about you. If you want, you can start a new collection from scratch.",
  startOver: "Start over",
  deleteError: "Couldn't delete, and nothing changed.",

  readyBackgrounds: "Ready-made backgrounds",
  customColor: "Custom color",
  chooseColor: "Choose color",
  hexColor: "Hex color (#rrggbb)",
  useColor: "Use this color",
  colorFormat: "Use a color in the #rrggbb format.",
};

const messages: Record<Lang, Messages> = { pt, en };

/** Textos no idioma atual. */
export function t(): Messages {
  return messages[current];
}
