import "./style.css";
import "./holo.css";
import { api, ApiError, inDiscord, resolveUrl, whenSignInExpires, type Album, type Card, type Catalog, type Config, type Me, type ProfileData, type PublicUser, type Rarity } from "./api";
import { setBackgroundPresets, setEarnedItems } from "./backgrounds";
import { attachGyro, cardElement, el, logoSvg, rarityText } from "./card";
import { watchDialogs } from "./foco";
import { openPackOverlay } from "./pack";
import { getLang, locale, pick, setLang, t, type Lang } from "./i18n";
import { clearMedia, protectCards } from "./media";
import { openCompletionScene } from "./cena";
import { openTargetPicker, progressPanel, saveTarget } from "./progress";
import { avatarElement } from "./avatar";
import { forgetOpened, isNew, loadOpened, markOpened } from "./novas";
import { newPieces, pieceNews, setPieces } from "./pecas";
import { profilePage } from "./profile";
import { saveTradesSetting, tradesPage } from "./trocas";
import { signIn, signOut } from "./session";

const app = document.querySelector<HTMLDivElement>("#app")!;

// ---------------------------------------------------------------- tema
// Escuro (#101820) ou claro (#F0FFFF). A escolha fica salva neste aparelho.
type Theme = "dark" | "light";
const themeKey = "sonaria.theme";

function storedTheme(): Theme {
  try {
    return localStorage.getItem(themeKey) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

const themeButton = el("button", { class: "corner-button", type: "button" });

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  const toLight = theme === "dark";
  themeButton.replaceChildren(el("span", { ariaHidden: "true" }, toLight ? "☀️" : "🌙"));
  themeButton.setAttribute("aria-label", t().themeTo(toLight));
  themeButton.title = t().themeTitle(toLight);
}

// ---------------------------------------------------------------- idioma
// Português ou inglês, escolhido em Configurações (menu da foto).

/** Desenha de novo a tela atual (usado ao trocar o idioma). */
let redraw: () => void = () => undefined;

function changeLanguage(lang: Lang) {
  setLang(lang);
  applyTheme(document.documentElement.dataset.theme === "light" ? "light" : "dark");
  dateFormat = new Intl.DateTimeFormat(locale(), { dateStyle: "long" });
  redraw();
}

themeButton.addEventListener("click", () => {
  const theme: Theme = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  applyTheme(theme);
  try {
    localStorage.setItem(themeKey, theme);
  } catch {
    // Sem armazenamento (ex.: janela privada): vale só até fechar.
  }
});
applyTheme(storedTheme());
document.body.append(el("div", { class: "corner-tools" }, themeButton));
watchDialogs();

type Filter = { rarity: string; onlyOwned: boolean; onlyMissing: boolean; onlyFavorites: boolean };
/** Tela atual: o inventory, um perfil (o seu = "me") ou as configurações. */
type View =
  | { name: "inventory" }
  | { name: "settings" }
  | { name: "trades" }
  | {
      name: "profile";
      userId: string;
      /** Álbum aberto na seção Álbuns do perfil. */
      albumId?: string;
      highlight?: string;
      /** Rolar até a seção Álbuns ao abrir. */
      focusAlbums?: boolean;
    };

const state = {
  config: null as Config | null,
  catalog: null as Catalog | null,
  /** Quando o catálogo foi carregado (os links das imagens vencem). */
  catalogAt: 0,
  me: null as Me | null,
  filter: { rarity: "all", onlyOwned: false, onlyMissing: false, onlyFavorites: false } as Filter,
  view: { name: "inventory" } as View,
  /** Cartas favoritas de quem está logado. */
  favorites: new Set<string>(),
  /** Quantas pessoas favoritaram cada carta. */
  favoriteCounts: new Map<string, number>(),
  /** Perfis já carregados, por id de usuário. */
  profiles: new Map<string, ProfileData>(),
  loadingProfiles: new Set<string>(),
  profileErrors: new Map<string, string>(),
  albumsById: new Map<string, Album>(),
  cardsById: new Map<string, Card>(),
  raritiesById: new Map<string, Rarity>(),
  /** Cartas que a pessoa tem: id → quantidade e data da primeira. */
  owned: new Map<string, { quantity: number; obtainedAt: string }>(),
  countdown: 0,
  /** O login venceu: a tela de entrar fica até a pessoa agir. */
  expired: false,
  /** Tela de trocas aberta: continua a mesma quando o resto da página é desenhado de novo. */
  tradesPage: null as HTMLElement | null,
};

let dateFormat = new Intl.DateTimeFormat(locale(), { dateStyle: "long" });

/** Aviso de projeto de fã, no pé de todas as telas. */
const fanNotice = () => el("footer", { class: "fan-notice" }, t().fanNotice);

function screenMessage(title: string, text: string, ...actions: HTMLElement[]) {
  app.replaceChildren(
    el(
      "main",
      { class: "splash" },
      el("div", { class: "splash__logo" }, logoSvg()),
      el("h1", {}, title),
      el("p", {}, text),
      actions.length ? el("div", { class: "splash__actions" }, ...actions) : null,
      fanNotice(),
    ),
  );
}

function loginScreen() {
  redraw = loginScreen;
  const actions: HTMLElement[] = [];
  if (state.config?.webLogin) {
    actions.push(el("a", { class: "button button--primary", href: resolveUrl("/auth/login") }, t().login));
  }
  screenMessage("CollectorS", state.config?.webLogin ? t().loginText : t().loginTextDiscord, ...actions);
}

function errorScreen(message: string | null) {
  redraw = () => errorScreen(message);
  screenMessage(
    t().loadError,
    message ?? t().checkConnection,
    el("button", { class: "button", type: "button", onclick: () => location.reload() }, t().retry),
  );
}

/** O login venceu com o app aberto. */
function expiredScreen() {
  if (state.expired) return;
  state.expired = true;
  document.querySelectorAll(".overlay, .tip").forEach((node) => node.remove());
  const draw = () => {
    screenMessage(
      t().signInExpired,
      t().signInAgain,
      inDiscord || !state.config?.webLogin
        ? actionButton(t().retry, () => location.reload())
        : el("a", { class: "button button--primary", href: resolveUrl("/auth/login") }, t().login),
    );
  };
  if (!inDiscord) signOut();
  redraw = draw;
  draw();
}

async function boot() {
  redraw = () => screenMessage("CollectorS", t().loading);
  redraw();

  try {
    state.config = await api<Config>("/api/config");
    // O catálogo só é entregue depois do login (cada pessoa recebe só as cartas que tem).
    const session = await signIn(state.config);
    if (session.status === "login-required") return loginScreen();
    await Promise.all([loadCatalog(), loadMe()]);
    whenSignInExpires(expiredScreen);
    render();
    // Quem nunca abriu um pacote começa por ele.
    if (state.me!.pack.first && state.me!.pack.available) openPack(true);
    else showOnce();
  } catch (error) {
    console.error(error);
    if (error instanceof ApiError && error.status === 401 && !inDiscord) {
      signOut();
      return loginScreen();
    }
    errorScreen(error instanceof ApiError ? error.message : null);
  }
}

async function loadCatalog() {
  const catalog = await api<Catalog>("/api/catalog");
  state.catalog = catalog;
  state.catalogAt = Date.now();
  state.cardsById = new Map(catalog.cards.map((card) => [card.id, card]));
  state.raritiesById = new Map(catalog.rarities.map((rarity) => [rarity.id, rarity]));
  state.albumsById = new Map(catalog.albums.map((album) => [album.id, album]));
  setBackgroundPresets(catalog.backgrounds);
  setPieces(catalog.pieces, catalog.testReward);
}

/** Cartas que acabaram de sair no pacote: troca a versão bloqueada pela completa. */
function unlockCards(cards: Card[]) {
  for (const card of cards) state.cardsById.set(card.id, card);
  // Carta que estreou com a página aberta ainda não está na lista: busca o catálogo de novo.
  if (cards.some((card) => !state.catalog!.cards.some((entry) => entry.id === card.id))) loadCatalog().then(render).catch(console.error);
  state.catalog!.cards = state.catalog!.cards.map((card) => state.cardsById.get(card.id) ?? card);
}

// Os links das imagens valem no mínimo 6 horas (src/web/links.ts). Se a página ficou aberta
// por mais de 5, pega links novos quando a pessoa volta para ela.
const linksMaxAge = 5 * 60 * 60 * 1000;
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !state.me || Date.now() - state.catalogAt < linksMaxAge) return;
  state.profiles.clear();
  clearMedia();
  loadCatalog().then(render).catch(console.error);
});

async function loadMe() {
  state.me = await api<Me>("/api/me");
  state.owned = new Map(
    state.me.collection.map((entry) => [entry.id, { quantity: entry.quantity, obtainedAt: entry.obtainedAt }]),
  );
  loadOpened(state.me.user.id, [...state.owned.keys()]);
  state.favorites = new Set(state.me.favorites);
  state.favoriteCounts = new Map(Object.entries(state.me.favoriteCounts));
  // O perfil próprio é carregado de novo (a coleção pode ter mudado).
  state.profiles.delete(state.me.user.id);
}

function render() {
  const { catalog, me } = state;
  if (!catalog || !me || state.expired) return;
  redraw = render;
  setEarnedItems(me.rewards);

  const view = state.view;
  const onProfile = view.name === "profile";
  const content =
    view.name === "profile"
      ? [profileView(view)]
      : view.name === "settings"
        ? [settingsView()]
        : view.name === "trades"
          ? [(state.tradesPage ??= newTradesPage())]
          : [tradeLine(), packPanel(), barPanel(), filters(catalog), grid(catalog)].filter((node) => node !== null);
  // No perfil, o banner começa no topo da interface e o menu flutua sobre ele.
  app.replaceChildren(el("div", { class: `shell ${onProfile ? "shell--profile" : ""}` }, header(me), el("main", { class: "shell__main" }, view.name === "inventory" ? el("h1", { class: "sr-only" }, t().inventoryTitle) : null, ...content), fanNotice()));
}

/** Abre a tela de trocas; cardId = já oferecendo esta carta. */
function openTrades(cardId?: string) {
  state.tradesPage = newTradesPage(cardId);
  goTo({ name: "trades" });
}

function newTradesPage(offerCardId?: string) {
  return tradesPage({
    raritiesById: state.raritiesById,
    cardsById: () => state.cardsById,
    owned: () => state.owned,
    offerCardId,
    onChanged: () => {
      const before = obtainedCards();
      Promise.all([loadCatalog(), loadMe()])
        .then(() => {
          render();
          tellNewPieces(before);
        })
        .catch(console.error);
    },
  });
}

/** Uma linha discreta na tela principal quando uma troca espera a pessoa. */
function tradeLine() {
  const notice = state.me!.trades?.notice;
  if (!notice) return null;
  return el(
    "div",
    { class: "trade-line" },
    el("p", {}, `🔁 ${notice === "resposta" ? t().tradeWaiting : t().tradeAnswered}`),
    el("button", { class: "button", type: "button", onclick: () => openTrades() }, t().view),
  );
}

function goTo(view: View) {
  if (view.name !== "trades" && state.tradesPage) {
    // Ao sair das trocas, o aviso da tela principal é conferido de novo.
    state.tradesPage = null;
    reloadMe();
  }
  state.view = view;
  render();
  const albums = view.name === "profile" && (view.focusAlbums || view.albumId) ? document.getElementById("albuns") : null;
  if (albums) albums.scrollIntoView({ block: "start" });
  else window.scrollTo({ top: 0 });
}

/** Configurações: idioma, quem vê o perfil e apagar os dados. */
function settingsView() {
  const option = (lang: Lang, label: string) => {
    const input = el("input", { type: "radio", name: "lang", value: lang, checked: getLang() === lang });
    input.addEventListener("change", () => changeLanguage(lang));
    return el("label", { class: `setting-option ${getLang() === lang ? "is-active" : ""}` }, input, el("span", {}, label));
  };
  return el(
    "section",
    { class: "settings" },
    el("h1", {}, t().settings),
    el(
      "fieldset",
      { class: "setting" },
      el("legend", {}, t().language),
      el("p", { class: "muted" }, t().languageHint),
      el("div", { class: "setting-options" }, option("pt", t().langPt), option("en", t().langEn)),
    ),
    privacySetting(),
    state.me!.trades ? tradesSetting() : null,
    el(
      "section",
      { class: "setting" },
      el("h2", {}, t().myData),
      el("p", { class: "muted" }, t().myDataHint),
      el("button", { class: "button button--danger", type: "button", onclick: openDeleteDialog }, t().deleteData),
    ),
  );
}

/** Perfil aberto ou fechado. A escolha fica na conta, não no aparelho. */
function privacySetting() {
  const status = el("p", { class: "muted", role: "status" });
  const option = (isPublic: boolean, label: string, hint: string) => {
    const active = state.me!.profile.isPublic === isPublic;
    const input = el("input", { type: "radio", name: "privacy", checked: active });
    input.addEventListener("change", async () => {
      status.textContent = t().saving;
      try {
        const { profile } = await api<{ profile: Me["profile"] }>("/api/profile", { method: "PUT", body: JSON.stringify({ isPublic }) });
        state.me!.profile = profile;
        state.profiles.delete(state.me!.user.id);
        render();
      } catch (error) {
        render();
        document.querySelector("#privacy-status")!.textContent = error instanceof ApiError ? error.message : t().saveError;
      }
    });
    return el(
      "label",
      { class: `setting-option setting-option--tall ${active ? "is-active" : ""}` },
      input,
      el("span", {}, el("strong", {}, label), el("small", { class: "muted" }, hint)),
    );
  };
  status.id = "privacy-status";
  return el(
    "fieldset",
    { class: "setting" },
    el("legend", {}, t().privacy),
    el("p", { class: "muted" }, t().privacyHint),
    el(
      "div",
      { class: "setting-options" },
      option(false, t().privacyClosed, t().privacyClosedHint),
      option(true, t().privacyOpen, t().privacyOpenHint),
    ),
    status,
  );
}

/** Liga e desliga as trocas da própria pessoa. Desligar cancela o que estiver aberto. */
function tradesSetting() {
  const { on } = state.me!.trades!;
  const status = el("p", { class: "muted", role: "status" });
  const button = el("button", { class: "button", type: "button" }, on ? t().tradesTurnOff : t().tradesTurnOn);
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await saveTradesSetting(!on);
      state.me!.trades = { on: !on, notice: null };
      render();
    } catch (error) {
      button.disabled = false;
      status.textContent = error instanceof ApiError ? error.message : t().saveError;
    }
  });
  return el(
    "section",
    { class: "setting" },
    el("h2", {}, t().tradesSetting),
    el("p", { class: "muted" }, t().tradesOffText),
    el("p", { class: "muted" }, t().tradeWarning),
    on ? el("p", { class: "muted" }, t().tradesOffWarning) : null,
    button,
    status,
  );
}

/** Confirmação para apagar os dados: a pessoa precisa escrever a palavra. */
function openDeleteDialog() {
  const word = t().deleteWord;
  const input = el("input", { type: "text", class: "picker__search", autocomplete: "off", ariaLabel: t().deleteType(word) });
  const status = el("p", { class: "muted", role: "status" });
  const cancel = el("button", { class: "button", type: "button" }, t().cancel);
  const confirm = el("button", { class: "button button--danger", type: "button", disabled: true }, t().deleteNow);
  input.addEventListener("input", () => {
    confirm.disabled = input.value.trim().toUpperCase() !== word;
  });
  const overlay = el(
    "div",
    { class: "overlay", role: "dialog", ariaModal: "true", ariaLabel: t().deleteTitle },
    el(
      "div",
      { class: "picker" },
      el("h2", {}, t().deleteTitle),
      el("p", {}, t().myDataHint),
      el("p", {}, t().deleteType(word)),
      input,
      status,
      el("div", { class: "dialog__actions" }, cancel, confirm),
    ),
  );
  let busy = false;
  const close = () => {
    if (busy) return;
    document.removeEventListener("keydown", onKey);
    overlay.classList.add("is-leaving");
    setTimeout(() => overlay.remove(), 220);
  };
  const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
  cancel.addEventListener("click", close);
  overlay.addEventListener("click", (event) => event.target === overlay && close());
  confirm.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    confirm.disabled = true;
    status.textContent = t().deleting;
    try {
      await api("/api/me/delete", { method: "POST", body: JSON.stringify({ confirm: true }) });
    } catch (error) {
      busy = false;
      confirm.disabled = false;
      status.textContent = error instanceof ApiError ? error.message : t().deleteError;
      return;
    }
    busy = false;
    close();
    state.profiles.clear();
    forgetOpened();
    clearMedia();
    redraw = () =>
      screenMessage(
        t().deleteDone,
        t().deleteDoneText,
        el("button", { class: "button button--primary", type: "button", onclick: () => ((state.view = { name: "inventory" }), void boot()) }, t().startOver),
      );
    redraw();
  });
  document.addEventListener("keydown", onKey);
  document.body.append(overlay);
  requestAnimationFrame(() => overlay.classList.add("is-open"));
  input.focus();
}

function profileUserId(view: Extract<View, { name: "profile" }>) {
  return view.userId === "me" ? state.me!.user.id : view.userId;
}

async function loadProfile(userId: string) {
  if (state.loadingProfiles.has(userId)) return;
  state.loadingProfiles.add(userId);
  state.profileErrors.delete(userId);
  try {
    const isMe = userId === state.me!.user.id;
    const data = await api<ProfileData>(`/api/profile/${isMe ? "me" : userId}`);
    state.profiles.set(userId, data);
  } catch (error) {
    state.profileErrors.set(userId, error instanceof ApiError ? error.message : t().profileError);
  } finally {
    state.loadingProfiles.delete(userId);
    render();
  }
}

function profileView(view: Extract<View, { name: "profile" }>) {
  const userId = profileUserId(view);
  const data = state.profiles.get(userId);
  if (!data) {
    const message = state.profileErrors.get(userId);
    if (message) {
      const retry = () => {
        state.profileErrors.delete(userId);
        render();
      };
      return emptyState("👤", message, actionButton(t().retry, retry), actionButton(t().backToInventory, () => goTo({ name: "inventory" })));
    }
    void loadProfile(userId);
    return el("p", { class: "empty" }, t().loadingProfile);
  }

  return profilePage({
    data,
    albums: state.catalog!.albums,
    // Inclui as cartas de quem é o perfil: dá para vê-las aqui mesmo sem ter.
    cardsById: new Map([...state.cardsById, ...data.cards.map((card) => [card.id, card] as const)]),
    raritiesById: state.raritiesById,
    albumId: view.albumId,
    highlight: view.highlight,
    onOpenAlbum: (albumId) => goTo({ name: "profile", userId: view.userId, albumId, focusAlbums: true }),
    onOpenCard: (card) => showDetail(card, state.catalog!.cards.findIndex((entry) => entry.id === card.id) + 1, { reveal: true }),
    onWatch: (album) => playScene([album]),
    onCustomized: () => {
      const { seen } = state.me!;
      if (!seen || seen.includes("dica-mostrar")) return;
      markSeen("dica-mostrar");
      showTip(state.me!.profile.isPublic ? t().shareTipOpen : t().shareTip);
    },
    onChange: (next) => {
      state.profiles.set(userId, next);
      if (next.isMe) state.me!.profile = next.profile;
      render();
    },
  });
}

/** Marca/desmarca a carta nos favoritos e atualiza a tela. */
async function toggleFavorite(card: Card) {
  const result = await api<{ favorited: boolean; favorites: number }>("/api/favorites", {
    method: "POST",
    body: JSON.stringify({ cardId: card.id }),
  });
  if (result.favorited) state.favorites.add(card.id);
  else state.favorites.delete(card.id);
  state.favoriteCounts.set(card.id, result.favorites);
  render();
  return result;
}

function header(me: Me) {
  return el(
    "header",
    { class: "topbar" },
    el(
      "button",
      { class: "brand", type: "button", ariaLabel: t().goHome, onclick: () => goTo({ name: "inventory" }) },
      logoSvg(),
      el("strong", {}, "CollectorS"),
    ),
    userMenu(me),
  );
}

/** Bolinha com a foto: abre o menu (Inventory, Perfil, Álbuns, Procurar pessoas, Sair). */
function userMenu(me: Me) {
  const button = el(
    "button",
    { class: "user", type: "button", ariaLabel: t().openMenu, ariaHasPopup: "menu", ariaExpanded: "false" },
    avatarElement(me.user, me.profile.avatar),
    el("span", { class: "user__name" }, me.user.name),
    el("span", { class: "user__caret", ariaHidden: "true" }, "▾"),
  );

  const item = (label: string, action: () => void, active = false) =>
    el(
      "button",
      {
        class: `menu__item ${active ? "is-active" : ""}`,
        type: "button",
        role: "menuitem",
        onclick: () => {
          close();
          action();
        },
      },
      label,
    );

  const view = state.view;
  const onMyProfile = view.name === "profile" && profileUserId(view) === me.user.id;
  const menu = el(
    "div",
    { class: "menu", role: "menu", hidden: true },
    item(t().menuInventory, () => goTo({ name: "inventory" }), view.name === "inventory"),
    item(t().menuProfile, () => goTo({ name: "profile", userId: "me" }), onMyProfile),
    item(t().menuAlbums, () => goTo({ name: "profile", userId: "me", focusAlbums: true })),
    me.trades ? item(t().menuTrades, () => openTrades(), view.name === "trades") : null,
    item(t().menuSearch, openPlayerSearch),
    item(t().menuSettings, () => goTo({ name: "settings" }), view.name === "settings"),
    inDiscord ? null : item(t().signOut, () => (signOut(), loginScreen())),
  );

  const onOutside = (event: MouseEvent) => {
    if (!wrapper.contains(event.target as Node)) close();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      close();
      button.focus();
    }
  };
  const open = () => {
    menu.hidden = false;
    button.setAttribute("aria-expanded", "true");
    document.addEventListener("click", onOutside);
    document.addEventListener("keydown", onKey);
    menu.querySelector<HTMLButtonElement>(".menu__item")?.focus();
  };
  function close() {
    menu.hidden = true;
    button.setAttribute("aria-expanded", "false");
    document.removeEventListener("click", onOutside);
    document.removeEventListener("keydown", onKey);
  }
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    if (menu.hidden) open();
    else close();
  });

  const wrapper = el("div", { class: "user-menu" }, button, menu);
  return wrapper;
}

type FoundPlayer = PublicUser & { username: string | null };

/** Quantos nomes da lista de perfis abertos aparecem antes do "… ver mais". */
const listPreview = 8;

/** Janela para procurar pessoas pelo nome e abrir o perfil delas, com a lista de perfis abertos embaixo. */
function openPlayerSearch() {
  const input = el("input", { type: "search", class: "picker__search", placeholder: t().searchPlaceholder, ariaLabel: t().searchTitle });
  const results = el("div", { class: "players", role: "list" });
  const hint = el("p", { class: "muted picker__status", role: "status" }, t().searchMin);
  const closeButton = el("button", { class: "icon-button overlay__close", type: "button", ariaLabel: t().close }, "✕");

  const playerButton = (player: FoundPlayer) =>
    el(
      "button",
      {
        class: "player",
        type: "button",
        role: "listitem",
        onclick: () => {
          close();
          goTo({ name: "profile", userId: player.id === state.me!.user.id ? "me" : player.id });
        },
      },
      avatarElement(player, null),
      el("span", {}, el("strong", {}, player.name), player.username ? el("small", { class: "muted" }, `@${player.username}`) : null),
    );

  // Lista de perfis abertos: 8 nomes e, se tiver mais, o "… ver mais" (que busca mais no servidor).
  const listItems = el("div", { class: "players players--lista", role: "list", ariaLabel: t().openProfiles });
  const listStatus = el("p", { class: "muted picker__status", role: "status" }, t().loadingList);
  const moreButton = el("button", { class: "players__mais", type: "button", hidden: true }, t().seeMore);
  const list = el("section", { class: "players-lista" }, el("h3", {}, t().openProfiles), listStatus, listItems, moreButton);
  const loaded: FoundPlayer[] = [];
  let shown = 0;
  let serverHasMore = true;
  let loading = false;

  const renderList = () => {
    listItems.replaceChildren(...loaded.slice(0, shown).map(playerButton));
    listStatus.textContent = loaded.length ? "" : t().noOpenProfiles;
    moreButton.hidden = shown >= loaded.length && !serverHasMore;
  };
  const showMore = async (count: number) => {
    if (loading) return;
    loading = true;
    moreButton.disabled = true;
    try {
      if (shown + count > loaded.length && serverHasMore) {
        const page = await api<{ players: FoundPlayer[]; more: boolean }>(`/api/players/list?from=${loaded.length}`);
        loaded.push(...page.players.filter((player) => !loaded.some((known) => known.id === player.id)));
        serverHasMore = page.more && page.players.length > 0;
      }
      shown = Math.min(shown + count, loaded.length);
      renderList();
    } catch (error) {
      listStatus.textContent = error instanceof ApiError ? error.message : t().searchError;
    } finally {
      loading = false;
      moreButton.disabled = false;
    }
  };
  moreButton.addEventListener("click", () => void showMore(20));
  void showMore(listPreview);

  let timer = 0;
  let request = 0;
  input.addEventListener("input", () => {
    window.clearTimeout(timer);
    // Nome ou @usuário: o @ do começo não conta (o servidor também tira).
    const query = input.value.trim().replace(/^@+/, "");
    if (query.length < 2) {
      ++request;
      results.replaceChildren();
      hint.textContent = t().searchMin;
      list.hidden = false;
      return;
    }
    list.hidden = true;
    hint.textContent = t().searching;
    timer = window.setTimeout(async () => {
      const current = ++request;
      try {
        const { players } = await api<{ players: FoundPlayer[] }>(`/api/players?q=${encodeURIComponent(query)}`);
        if (current !== request) return;
        hint.textContent = players.length ? "" : t().nobody;
        results.replaceChildren(...players.map(playerButton));
      } catch (error) {
        if (current === request) hint.textContent = error instanceof ApiError ? error.message : t().searchError;
      }
    }, 300);
  });

  const overlay = el(
    "div",
    { class: "overlay", role: "dialog", ariaModal: "true", ariaLabel: t().searchTitle },
    closeButton,
    el("div", { class: "picker" }, el("h2", {}, t().searchTitle), input, hint, results, list),
  );
  const close = () => {
    document.removeEventListener("keydown", onKey);
    overlay.classList.add("is-leaving");
    setTimeout(() => overlay.remove(), 220);
  };
  const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
  closeButton.addEventListener("click", close);
  overlay.addEventListener("click", (event) => event.target === overlay && close());
  document.addEventListener("keydown", onKey);
  document.body.append(overlay);
  requestAnimationFrame(() => overlay.classList.add("is-open"));
  input.focus();
}

/**
 * Pergunta ao servidor se algo mudou na conta desde a última leitura: cartas, pontos ou prêmios.
 * true = a ação foi gravada mesmo sem a resposta ter chegado. null = o servidor não respondeu.
 */
async function wasSaved(): Promise<boolean | null> {
  const account = ({ collection, progress, rewards }: Me) => JSON.stringify([collection.reduce((sum, entry) => sum + entry.quantity, 0), progress?.points, rewards.length]);
  // state.owned acompanha a sessão; state.me.collection é de quando a página abriu.
  const before = account({ ...state.me!, collection: [...state.owned].map(([id, entry]) => ({ id, ...entry })) });
  try {
    // Um instante para o pedido que ficou no caminho terminar.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await Promise.all([loadCatalog(), loadMe()]);
  } catch {
    return null;
  }
  if (account(state.me!) === before) return false;
  render();
  return true;
}

/** Busca de novo os dados da pessoa e redesenha a tela. */
function reloadMe() {
  loadMe().then(render).catch(console.error);
}

/** Cartas da pessoa, sem as especiais. */
const obtainedCards = () => state.catalog!.cards.filter((card) => !card.special && state.owned.has(card.id));

/** Avisa se as cartas novas liberaram alguma peça de perfil. */
function tellNewPieces(before: Card[]) {
  const fresh = newPieces(before, obtainedCards());
  if (fresh.length) showTip(fresh.map(pieceNews).join(" · "));
}

/** Abre um pacote. first = primeiro pacote da pessoa, na tela toda. */
function openPack(first = false) {
  const before = obtainedCards();
  openPackOverlay({
    raritiesById: state.raritiesById,
    albumsById: state.albumsById,
    count: state.me!.pack.count,
    first,
    unlocked: () => newPieces(before, obtainedCards()),
    onStale: reloadMe,
    wasSaved: () => wasSaved(),
    onOpened: ({ cards: opened, after }) => {
      if (after) Object.assign(state.me!, after);
      else reloadMe();
      unlockCards(opened.map((entry) => entry.card));
      const now = new Date().toISOString();
      opened.forEach(({ id, quantity }) => state.owned.set(id, { quantity, obtainedAt: state.owned.get(id)?.obtainedAt ?? now }));
      state.profiles.delete(state.me!.user.id);
      state.filter = { ...state.filter, onlyOwned: false, onlyMissing: false, onlyFavorites: false };
      render();
    },
    onClosed: (opened) => opened && showOnce(),
  });
}

/** Cartas que faltam, com o número delas no inventory. */
const missingCards = () =>
  state.catalog!.cards.map((card, index) => ({ card, number: index + 1 })).filter(({ card }) => !state.owned.has(card.id));

/** Marca como visto na conta. Se falhar, a pessoa só vê de novo na próxima visita. */
function markSeen(item: string) {
  state.me!.seen?.push(item);
  api("/api/seen", { method: "POST", body: JSON.stringify({ item }) }).catch(console.error);
}

/** Aviso curto no rodapé da tela, com botão de fechar. */
function showTip(text: string) {
  const tip = el("div", { class: "tip", role: "status" }, el("p", {}, text));
  tip.append(el("button", { class: "icon-button", type: "button", ariaLabel: t().close, onclick: () => tip.remove() }, "✕"));
  document.body.append(tip);
}

/** O que aparece uma vez só: a cena de coleção completa e o convite para escolher uma carta. */
function showOnce() {
  const { seen, rewards, progress, pack } = state.me!;
  if (!seen) return;

  const completed = state.catalog!.albums.filter((album) => rewards.includes(album.reward.id) && !seen.includes(`cena:${album.id}`));
  if (completed.length) {
    completed.forEach((album) => markSeen(`cena:${album.id}`));
    playScene(completed, showOnce, () => markSeen("cena-pulada"));
    return;
  }

  const missing = missingCards();
  if (pack.first || seen.includes("convite") || !progress || progress.target || !missing.length) return;
  markSeen("convite");
  openTargetPicker({
    progress,
    missing,
    raritiesById: state.raritiesById,
    invite: true,
    onChange: (next) => {
      state.me!.progress = next;
      render();
    },
  });
}

function playScene(albums: Album[], onClose?: () => void, onSkip?: () => void) {
  const next = state
    .catalog!.albums.map((album) => ({ album, have: album.cards.filter((id) => state.owned.has(id)).length }))
    .filter(({ album, have }) => have < album.cards.length)
    .sort((a, b) => b.have / b.album.cards.length - a.have / a.album.cards.length)[0];
  openCompletionScene({ albums, cardsById: state.cardsById, raritiesById: state.raritiesById, next: next ?? null, onClose, onSkip });
}

function packPanel() {
  const pack = state.me!.pack;

  window.clearInterval(state.countdown);

  const button = el(
    "button",
    { class: "button button--primary button--glow", type: "button", disabled: !pack.available },
    pack.available ? t().openDaily : t().packOpened,
  );

  button.addEventListener("click", () => openPack());

  let text: HTMLElement;
  if (pack.available) {
    text = el(
      "p",
      {},
      state.me!.testMode
        ? t().packTest
        : pack.max > 1
          ? t().packsStored(pack.count, pack.max)
          : t().cardsWaiting(state.catalog!.cardsPerPack),
    );
  } else {
    // Sem relógio correndo, para não pressionar. Quando o dia vira, a tela se atualiza sozinha.
    text = el("p", {}, t().nextPackIn(pack.max));
    const tick = () => {
      if (new Date(pack.nextResetAt).getTime() > Date.now()) return;
      window.clearInterval(state.countdown);
      // O dia virou: além do pacote, cartas novas podem ter estreado.
      Promise.all([loadCatalog(), loadMe()]).then(render).catch(console.error);
    };
    state.countdown = window.setInterval(tick, 30_000);
  }

  return el(
    "section",
    { class: `pack-panel ${pack.available ? "is-ready" : ""}` },
    el("div", { class: "pack-panel__art" }, el("span", { class: "mini-pack" }, logoSvg())),
    el("div", { class: "pack-panel__text" }, el("h2", {}, t().dailyPack), text, releaseLine()),
    button,
    chancesDetails(),
  );
}

/** "Novas cartas em 8 de fevereiro.": só a data, sem contagem. */
function releaseLine() {
  const day = state.catalog!.nextRelease;
  if (!day) return null;
  const date = new Intl.DateTimeFormat(locale(), { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
  return el("p", { class: "muted" }, t().newCardsOn(date));
}

/** Barra das repetidas. null enquanto o banco não tem os pontos (falta a migração 011). */
function barPanel() {
  const progress = state.me!.progress;
  // Antes da primeira carta, a barra só atrapalha.
  if (!progress || !state.owned.size) return null;
  return progressPanel({
    progress,
    missing: missingCards(),
    items: state.catalog!.items,
    rewards: state.me!.rewards,
    wasSaved: async () => {
      const saved = await wasSaved();
      if (saved) showTip(t().wasSaved);
      return saved;
    },
    onItem: (item, { after }) => {
      if (after) Object.assign(state.me!, after);
      else reloadMe();
      state.profiles.delete(state.me!.user.id);
      render();
      document.querySelector(".bar-panel__status")!.textContent = t().itemGot(pick(item.name, item.nameEn));
    },
    raritiesById: state.raritiesById,
    onChange: (next) => {
      state.me!.progress = next;
      render();
    },
    onRedeemed: ({ card, after }) => {
      const before = obtainedCards();
      unlockCards([card]);
      state.owned.set(card.id, { quantity: 1, obtainedAt: new Date().toISOString() });
      if (after) Object.assign(state.me!, after);
      else reloadMe();
      state.profiles.delete(state.me!.user.id);
      render();
      showDetail(card, state.catalog!.cards.findIndex((entry) => entry.id === card.id) + 1, {
        onClose: () => {
          tellNewPieces(before);
          showOnce();
        },
      });
    },
  });
}

/** Chances de cada raridade, abertas para todo mundo ver. */
function chancesDetails() {
  const percent = new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 });
  return el(
    "details",
    { class: "chances" },
    el("summary", {}, t().chances),
    el(
      "ul",
      {},
      ...state.catalog!.rarities
        .filter((rarity) => rarity.chance > 0)
        .map((rarity) =>
          el(
            "li",
            { style: `--rarity:${rarity.color};--chance:${rarity.chance}%` },
            el("span", {}, `${rarity.symbol} ${pick(rarity.name, rarity.nameEn)}`),
            el("strong", {}, `${percent.format(rarity.chance)}%`),
          ),
        ),
    ),
    el("p", {}, t().chancesHint),
  );
}

function filters(catalog: Catalog) {
  const chip = (id: string, label: string, color?: string) => {
    const active = state.filter.rarity === id;
    return el(
      "button",
      {
        class: `chip ${active ? "is-active" : ""}`,
        type: "button",
        style: color ? `--chip:${color}` : "",
        onclick: () => {
          state.filter.rarity = id;
          render();
        },
      },
      label,
    );
  };

  const toggle = (key: "onlyOwned" | "onlyMissing" | "onlyFavorites", label: string) =>
    el(
      "button",
      {
        class: `chip chip--toggle ${state.filter[key] ? "is-active" : ""}`,
        type: "button",
        onclick: () => {
          const next = !state.filter[key];
          state.filter.onlyOwned = false;
          state.filter.onlyMissing = false;
          state.filter.onlyFavorites = false;
          state.filter[key] = next;
          render();
        },
      },
      label,
    );

  return el(
    "nav",
    { class: "filters", ariaLabel: t().filters },
    el(
      "div",
      { class: "filters__group" },
      chip("all", t().all),
      ...catalog.rarities.map((rarity) => chip(rarity.id, `${rarity.symbol} ${pick(rarity.name, rarity.nameEn)}`, rarity.color)),
    ),
    el("div", { class: "filters__group" }, toggle("onlyFavorites", t().favoritesFilter(state.favorites.size)), toggle("onlyOwned", t().ownedFilter), toggle("onlyMissing", t().missingFilter)),
  );
}

/** Tela vazia: ícone, uma frase e, quando ajuda, um botão que resolve. */
function emptyState(icon: string, text: string, ...actions: (HTMLElement | null)[]) {
  return el("div", { class: "empty" }, el("span", { class: "empty__icon", ariaHidden: "true" }, icon), el("p", {}, text), ...actions);
}

const actionButton = (label: string, action: () => void) => el("button", { class: "button", type: "button", onclick: action }, label);

/** Nenhuma carta com os filtros escolhidos: diz por quê e oferece a saída. */
function emptyGrid() {
  const { filter } = state;
  const show = (change: Partial<Filter>) => () => {
    state.filter = { ...filter, ...change };
    render();
  };
  const all: Filter = { rarity: "all", onlyOwned: false, onlyMissing: false, onlyFavorites: false };
  if (filter.onlyFavorites) {
    return state.favorites.size
      ? emptyState("☆", t().noFavoritesOfRarity, actionButton(t().showAllRarities, show({ rarity: "all" })))
      : emptyState("☆", t().noFavorites, actionButton(t().showAll, show(all)));
  }
  if (filter.onlyMissing && !missingCards().length) return emptyState("🎉", t().nothingMissing, actionButton(t().showAll, show(all)));
  if (filter.onlyOwned && !state.owned.size) {
    return emptyState("🎴", t().noCardsOwned, state.me!.pack.available ? actionButton(t().openDaily, () => openPack()) : actionButton(t().showAll, show(all)));
  }
  return emptyState("🔍", t().emptyFilter, actionButton(t().clearFilters, show(all)));
}

function grid(catalog: Catalog) {
  const rarityOrder = new Map(catalog.rarities.map((rarity, index) => [rarity.id, index]));
  const cards = catalog.cards
    .map((card, index) => ({ card, number: index + 1 }))
    .filter(({ card }) => state.filter.rarity === "all" || card.rarity === state.filter.rarity)
    .filter(({ card }) => !state.filter.onlyOwned || state.owned.has(card.id))
    .filter(({ card }) => !state.filter.onlyMissing || !state.owned.has(card.id))
    .filter(({ card }) => !state.filter.onlyFavorites || state.favorites.has(card.id))
    .sort((a, b) => (rarityOrder.get(a.card.rarity)! - rarityOrder.get(b.card.rarity)!) || a.number - b.number);

  if (!cards.length) {
    return emptyGrid();
  }

  // Ordem da tela: as especiais ficam no fim.
  const sequence = [...cards.filter(({ card }) => !card.special), ...cards.filter(({ card }) => card.special)];
  const tiles = (list: typeof cards) =>
    list.map(({ card, number }) => {
      const rarity = state.raritiesById.get(card.rarity)!;
      const quantity = state.owned.get(card.id)?.quantity ?? 0;
      const owned = quantity > 0;
      const fresh = owned && isNew(card.id);
      const tile = el(
        "button",
        { class: `tile ${owned ? "" : "tile--missing"}`, type: "button", ariaLabel: owned ? [fresh ? t().newCardLabel(card.name) : card.name, pick(rarity.name, rarity.nameEn), quantity > 1 ? `×${quantity}` : ""].filter(Boolean).join(", ") : t().missingCard(number) },
        cardElement(card, { rarity, owned, interactive: owned }),
        quantity > 1 ? el("span", { class: "tile__count", title: t().youHave(quantity) }, `×${quantity}`) : null,
        state.favorites.has(card.id) ? el("span", { class: "tile__fav", title: t().favorite }, "★") : null,
        fresh ? el("span", { class: "tile__new", ariaHidden: "true" }, t().newBadge) : null,
        el(
          "span",
          { class: "tile__caption" },
          el("span", { class: "tile__number" }, card.special ? "✦" : `#${String(number).padStart(3, "0")}`),
          el("span", { class: "tile__name" }, owned ? card.name : "???"),
          el("span", { class: "tile__rarity", style: rarityText(rarity.color) }, rarity.symbol),
        ),
      );
      tile.addEventListener("click", () => showDetail(card, number, { sequence }));
      return tile;
    });

  const special = cards.filter(({ card }) => card.special);
  return el(
    "div",
    {},
    el("section", { class: "grid" }, ...tiles(cards.filter(({ card }) => !card.special))),
    special.length
      ? el("section", { class: "special-group" }, el("h2", {}, t().specialGroup), el("p", { class: "muted" }, t().specialHint), el("div", { class: "grid" }, ...tiles(special)))
      : null,
  );
}

/**
 * Detalhe da carta. reveal = true mostra a carta mesmo que você não tenha
 * (ex.: aberta no mostruário ou no álbum de outra pessoa).
 * sequence: cartas da grade, para passar de uma em uma. arrived: veio de outra carta, por este lado.
 */
type DetailOptions = {
  reveal?: boolean;
  onClose?: () => void;
  sequence?: { card: Card; number: number }[];
  arrived?: "previous" | "next";
  /** Alguma carta desta sequência deixou de ser nova: a grade é desenhada de novo ao fechar. */
  dirty?: boolean;
};

function showDetail(card: Card, number: number, options: DetailOptions = {}) {
  const { reveal = false, onClose, sequence } = options;
  const dirty = (state.owned.has(card.id) && markOpened(card.id)) || Boolean(options.dirty);
  const rarity = state.raritiesById.get(card.rarity)!;
  const entry = state.owned.get(card.id);
  const owned = Boolean(entry);
  const visible = (owned || reveal) && Boolean(card.image);

  const big = cardElement(card, { rarity, owned: visible, interactive: visible, size: "large" });
  const stopGyro = visible ? attachGyro(big) : () => undefined;

  // ⭐ Favoritar (toggle) com o total de pessoas ao lado.
  const favStatus = el("span", { class: "detail__status muted", role: "status" });
  const favButton = el("button", { class: "fav-button", type: "button" });
  const paintFavorite = () => {
    const mine = state.favorites.has(card.id);
    const count = state.favoriteCounts.get(card.id) ?? 0;
    favButton.replaceChildren(el("span", { class: "fav-button__star", ariaHidden: "true" }, mine ? "★" : "☆"), el("span", {}, String(count)));
    favButton.classList.toggle("is-active", mine);
    favButton.setAttribute("aria-pressed", String(mine));
    favButton.setAttribute(
      "aria-label",
      `${mine ? t().removeFavorite : t().addFavorite} · ${t().favPeople(count)}`,
    );
    favButton.title = owned ? (mine ? t().removeFavorite : t().addFavorite) : t().onlyOwnedFavorite;
    favButton.disabled = !owned;
  };
  paintFavorite();
  favButton.addEventListener("click", async () => {
    favButton.disabled = true;
    favStatus.textContent = "";
    try {
      const result = await toggleFavorite(card);
      favStatus.textContent = result.favorited ? t().addedFavorite : t().removedFavorite;
    } catch (error) {
      favStatus.textContent = error instanceof ApiError ? error.message : t().favoriteError;
    }
    paintFavorite();
  });

  // 📒 Ver o álbum do qual a carta faz parte.
  const album = card.album ? state.albumsById.get(card.album) : undefined;
  const albumName = card.collection ?? (album ? pick(album.title, album.titleEn) : "");
  const albumButton = album
    ? el(
        "button",
        {
          class: "button detail__album",
          type: "button",
          ariaLabel: t().seeAlbum(albumName),
          title: t().seeAlbum(albumName),
          onclick: () => {
            close();
            goTo({ name: "profile", userId: "me", albumId: album.id, highlight: card.id, focusAlbums: true });
          },
        },
        `📒 ${albumName}`,
      )
    : null;

  // 🎯 Escolher esta carta para os pontos das repetidas (só se faltar).
  const progress = state.me!.progress;
  const chosen = progress?.target === card.id;
  const wantButton =
    progress && !owned && state.cardsById.has(card.id)
      ? el("button", { class: "button", type: "button", disabled: chosen }, chosen ? t().wantedCard : t().wantCard)
      : null;
  wantButton?.addEventListener("click", async () => {
    wantButton.disabled = true;
    try {
      state.me!.progress = await saveTarget(card.id);
      wantButton.textContent = t().wantedCard;
      render();
    } catch (error) {
      wantButton.disabled = false;
      favStatus.textContent = error instanceof ApiError ? error.message : t().saveError;
    }
  });

  // 🔁 Oferecer a repetida em uma troca.
  const tradeButton =
    state.me!.trades && entry && entry.quantity > 1 && !card.special && state.view.name === "inventory"
      ? el("button", { class: "button", type: "button", onclick: () => (close(), openTrades(card.id)) }, t().offerInTrade)
      : null;

  const closeButton = el("button", { class: "icon-button overlay__close", type: "button", ariaLabel: t().close }, "✕");
  // ‹ › Passar para a carta ao lado, na ordem e no filtro da grade.
  const position = sequence?.findIndex((entry) => entry.card.id === card.id) ?? -1;
  const sideButton = (side: "previous" | "next") => {
    if (!sequence?.[position + (side === "next" ? 1 : -1)]) return null;
    const label = side === "next" ? t().nextCard : t().previousCard;
    return el("button", { class: `icon-button detail__side detail__side--${side}`, type: "button", ariaLabel: label, onclick: () => walk(side) }, side === "next" ? "›" : "‹");
  };
  const previousButton = sideButton("previous");
  const nextButton = sideButton("next");
  const walk = (side: "previous" | "next") => {
    const target = sequence?.[position + (side === "next" ? 1 : -1)];
    if (!target) return;
    leave();
    overlay.remove();
    // A carta pode ter mudado com a janela aberta (chegou, por exemplo): usa a versão de agora.
    showDetail(state.cardsById.get(target.card.id) ?? target.card, target.number, { ...options, dirty, arrived: side });
  };

  const overlay = el(
    "div",
    { class: `overlay ${options.arrived ? "is-open" : ""}`, role: "dialog", ariaModal: "true", ariaLabel: visible ? card.name : t().missingCard(number) },
    closeButton,
    previousButton,
    nextButton,
    el(
      "div",
      { class: "detail" },
      el("div", { class: "detail__card" }, big),
      el(
        "div",
        { class: "detail__info" },
        el("span", { class: "detail__number" }, card.special ? `✦ ${t().specialGroup}` : `#${String(number).padStart(3, "0")}`),
        el("h2", {}, card.name || t().unknownCard),
        visible && card.collection ? el("p", { class: "detail__collection" }, t().collection(card.collection)) : null,
        el("p", { class: "detail__rarity", style: rarityText(rarity.color) }, `${rarity.symbol} ${pick(rarity.name, rarity.nameEn)}${visible && card.holo ? ` · ${t().holographic}` : ""}`),
        visible && card.description ? el("p", {}, pick(card.description, card.descriptionEn)) : null,
        visible && card.artist ? el("p", { class: "detail__artist" }, t().artist(card.artist)) : null,
        el(
          "p",
          { class: "muted" },
          owned
            ? entry!.quantity > 1
              ? t().copies(entry!.quantity, dateFormat.format(new Date(entry!.obtainedAt)))
              : t().obtained(dateFormat.format(new Date(entry!.obtainedAt)))
            : t().notOwned,
        ),
        el("div", { class: "detail__actions" }, favButton, albumButton, wantButton, tradeButton, favStatus),
        visible && card.holo ? el("p", { class: "muted hint" }, t().holoHint) : null,
        sequence && sequence.length > 1 ? el("p", { class: "muted detail__position", role: "status" }, t().cardPosition(position + 1, sequence.length)) : null,
      ),
    ),
  );

  const leave = () => {
    stopGyro();
    document.removeEventListener("keydown", onKey);
  };
  const close = () => {
    leave();
    if (dirty && state.view.name === "inventory") render();
    onClose?.();
    overlay.classList.add("is-leaving");
    setTimeout(() => overlay.remove(), 220);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") close();
    if (event.key === "ArrowLeft") walk("previous");
    if (event.key === "ArrowRight") walk("next");
  };

  closeButton.addEventListener("click", close);
  overlay.addEventListener("click", (event) => event.target === overlay && close());
  document.addEventListener("keydown", onKey);
  document.body.append(overlay);
  requestAnimationFrame(() => overlay.classList.add("is-open"));
  // Ao passar de carta em carta, o foco fica no botão usado.
  ((options.arrived === "next" ? nextButton : options.arrived === "previous" ? previousButton : null) ?? closeButton).focus();
}

protectCards();
void boot();
