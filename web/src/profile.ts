import { albumList, albumPage } from "./album";
import { api, resolveUrl, type Album, type AlbumLayout, type Card, type ProfileData, type ProfileSettings, type Rarity } from "./api";
import { attachWeather, weatherLayer } from "./clima";
import { openBackgroundPicker, paintBackground } from "./backgrounds";
import { attachGyro, cardElement, el } from "./card";
import { pick, t } from "./i18n";

// Página de perfil: banner (some de cima para baixo), foto, o Display (um
// mostruário com uma carta) e, abaixo, a seção Álbuns (arrumação livre + fundo).

/** Foto de perfil: a do Discord ou um fundo/cor com a inicial do nome. */
export function avatarElement(user: { name: string; avatar: string }, custom: string | null, className = "avatar") {
  if (!custom) {
    const img = el("img", { class: className, src: resolveUrl(user.avatar), alt: "" });
    img.addEventListener("error", () => img.replaceWith(avatarElement(user, "preset:nebulosa", className)));
    return img;
  }
  return paintBackground(
    el("span", { class: `${className} avatar--custom`, ariaHidden: "true" }, (user.name.trim()[0] ?? "?").toUpperCase()),
    custom,
  );
}

type ProfilePageOptions = {
  data: ProfileData;
  albums: Album[];
  cardsById: Map<string, Card>;
  raritiesById: Map<string, Rarity>;
  /** Álbum aberto na seção Álbuns (sem ele, mostra a lista). */
  albumId?: string;
  highlight?: string;
  /** Abre um álbum (ou volta para a lista, com undefined). */
  onOpenAlbum: (albumId?: string) => void;
  onOpenCard: (card: Card) => void;
  /** Mostra de novo a cena de coleção completa. */
  onWatch: (album: Album) => void;
  /** Chamado depois de salvar algo (a página é desenhada de novo com os dados novos). */
  onChange: (data: ProfileData) => void;
};

export function profilePage(options: ProfilePageOptions) {
  const { data, albums, cardsById, raritiesById } = options;
  const owned = new Map(data.collection.map((entry) => [entry.id, entry]));
  // Cartas especiais também não.
  const counted = [...cardsById.values()].filter((card) => !card.special);
  const totalCards = counted.length;
  // Cartas tiradas do catálogo (active: false) não contam no progresso.
  const ownedCards = counted.filter((card) => owned.has(card.id)).length;

  const saveProfile = async (update: Partial<Omit<ProfileSettings, "showcase">> & { showcase?: Partial<ProfileSettings["showcase"]> }) => {
    const result = await api<{ profile: ProfileSettings }>("/api/profile", { method: "PUT", body: JSON.stringify(update) });
    options.onChange({ ...data, profile: result.profile });
  };

  // ---------------------------------------------------------------- cabeçalho
  const banner = paintBackground(el("div", { class: "profile__banner", ariaHidden: "true" }), data.profile.banner);
  const avatar = avatarElement(data.user, data.profile.avatar, "profile__avatar");

  const editButtons = data.isMe
    ? el(
        "div",
        { class: "profile__edit" },
        el(
          "button",
          {
            class: "button",
            type: "button",
            onclick: () =>
              openBackgroundPicker({
                title: t().bannerTitle,
                value: data.profile.banner,
                noneLabel: t().defaultOption,
                onPick: (value) => saveProfile({ banner: value }),
              }),
          },
          t().bannerButton,
        ),
        el(
          "button",
          {
            class: "button",
            type: "button",
            onclick: () =>
              openBackgroundPicker({
                title: t().photoTitle,
                value: data.profile.avatar,
                noneLabel: t().discordPhoto,
                onPick: (value) => saveProfile({ avatar: value }),
              }),
          },
          t().photoButton,
        ),
      )
    : null;

  const titleAlbum = albums.find((album) => album.reward.id === data.profile.title);
  const head = el(
    "header",
    { class: "profile__head" },
    avatar,
    el(
      "div",
      { class: "profile__who" },
      el("h1", {}, data.user.name),
      titleAlbum ? el("span", { class: "profile__title" }, `🏅 ${pick(titleAlbum.reward.name, titleAlbum.reward.nameEn)}`) : null,
      data.user.username ? el("span", { class: "muted" }, `@${data.user.username}`) : null,
      data.isMe
        ? el("span", { class: "muted profile__privacy" }, data.profile.isPublic ? t().profileOpenBadge : t().profileClosedBadge)
        : null,
      el("span", { class: "profile__stats" }, t().cardsCount(ownedCards, totalCards)),
    ),
    editButtons,
  );

  // ---------------------------------------------------------------- Álbuns
  let albumsContent: HTMLElement;
  const openAlbum = options.albumId ? albums.find((album) => album.id === options.albumId) : undefined;
  if (openAlbum) {
    const album = openAlbum;
    const saved = data.albums[album.id];
    const saveAlbum = async (body: { layout?: AlbumLayout | null; background?: string | null }) => {
      const result = await api<{ layout: AlbumLayout; background: string | null }>(`/api/albums/${album.id}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      options.onChange({ ...data, albums: { ...data.albums, [album.id]: result } });
    };
    albumsContent = albumPage({
      album,
      cardsById,
      raritiesById,
      owned,
      saved: saved?.layout,
      background: saved?.background ?? null,
      editable: data.isMe,
      highlight: options.highlight,
      reward: rewardView(album, data, saveProfile, options.onWatch),
      onBack: () => options.onOpenAlbum(undefined),
      onOpenCard: options.onOpenCard,
      onSave: (layout) => saveAlbum({ layout }),
      onEditBackground: () =>
        openBackgroundPicker({
          title: t().albumBackground(pick(album.title, album.titleEn)),
          value: saved?.background ?? null,
          noneLabel: t().defaultOption,
          onPick: (value) => saveAlbum({ background: value }),
        }),
    });
  } else {
    albumsContent = albumList(
      albums,
      owned,
      (album) => options.onOpenAlbum(album.id),
      (album) => data.albums[album.id]?.background ?? null,
    );
  }

  return el(
    "section",
    { class: "profile" },
    banner,
    head,
    el(
      "section",
      { class: "display" },
      el("div", { class: "display__head" }, el("h2", {}, t().display)),
      showcaseView(options, owned, saveProfile),
    ),
    el(
      "section",
      { class: "display", id: "albuns" },
      el("div", { class: "display__head" }, el("h2", {}, t().albumsSection)),
      albumsContent,
    ),
  );
}

/** Prêmio do álbum: aparece desde o começo, com o que falta para ganhar. */
function rewardView(album: Album, data: ProfileData, saveProfile: (update: { title: string | null }) => Promise<void>, onWatch: (album: Album) => void) {
  const { reward } = album;
  const earned = data.rewards.includes(reward.id);
  const using = data.profile.title === reward.id;
  const status = el("p", { class: "muted", role: "status" }, earned ? (data.isMe ? t().rewardEarned : "") : t().rewardSoon);
  const button = el("button", { class: "button", type: "button" }, using ? t().removeTitle : t().useTitle);
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await saveProfile({ title: using ? null : reward.id });
    } catch (error) {
      button.disabled = false;
      status.textContent = error instanceof Error ? error.message : t().saveError;
    }
  });
  return el(
    "div",
    { class: `reward ${earned ? "is-earned" : ""}` },
    reward.weather
      ? el("div", { class: "reward__preview", ariaHidden: "true" }, weatherLayer(reward.weather, 6))
      : el("span", { ariaHidden: "true" }, "🏅"),
    el("div", {}, el("strong", {}, t().rewardTitle), el("p", {}, t().rewardText(pick(reward.name, reward.nameEn), Boolean(reward.weather))), status),
    earned && data.isMe
      ? el("div", { class: "reward__actions" }, el("button", { class: "button", type: "button", onclick: () => onWatch(album) }, t().watchAgain), button)
      : null,
  );
}

// Giroscópio do mostruário (só um por vez: o perfil é redesenhado a cada mudança).
let stopShowcaseGyro: () => void = () => undefined;

/** Display: uma carta em destaque, sem redimensionar, sobre o fundo escolhido. */
function showcaseView(
  options: ProfilePageOptions,
  owned: Map<string, { quantity: number }>,
  saveProfile: (update: { showcase: Partial<ProfileSettings["showcase"]> }) => Promise<void>,
) {
  const { data, cardsById, raritiesById } = options;
  const { cardId, background } = data.profile.showcase;
  const card = cardId ? cardsById.get(cardId) : undefined;
  const rarity = card ? raritiesById.get(card.rarity) : undefined;

  const stage = paintBackground(el("div", { class: "showcase" }), background);
  if (card && rarity) {
    const big = cardElement(card, { rarity, owned: true, interactive: true, size: "large" });
    stopShowcaseGyro();
    stopShowcaseGyro = attachGyro(big);
    const open = el("button", { class: "showcase__card", type: "button", ariaLabel: t().viewCard(card.name), onclick: () => options.onOpenCard(card) }, big);
    stage.append(
      open,
      el(
        "p",
        { class: "showcase__caption" },
        el("strong", {}, card.name),
        el("span", { style: `color:${rarity.color}` }, `${rarity.symbol} ${pick(rarity.name, rarity.nameEn)}`),
      ),
    );
  } else {
    stage.append(
      el(
        "p",
        { class: "showcase__empty" },
        data.isMe ? t().showcaseEmptyMe : t().showcaseEmptyOther,
      ),
    );
  }

  // Clima: só com a carta de uma coleção que a pessoa completou.
  const album = card ? options.albums.find((entry) => entry.cards.includes(card.id)) : undefined;
  if (album?.reward.weather && data.rewards.includes(album.reward.id)) attachWeather(stage, album.reward.weather);

  const tools = data.isMe
    ? el(
        "div",
        { class: "showcase__tools" },
        el(
          "button",
          {
            class: "button button--primary",
            type: "button",
            onclick: () =>
              openCardPicker({
                cards: [...cardsById.values()].filter((item) => owned.has(item.id)),
                raritiesById,
                current: cardId,
                onPick: (id) => saveProfile({ showcase: { cardId: id } }),
              }),
          },
          card ? t().changeCard : t().chooseCard,
        ),
        el(
          "button",
          {
            class: "button",
            type: "button",
            onclick: () =>
              openBackgroundPicker({
                title: t().showcaseBackground,
                value: background,
                noneLabel: t().defaultOption,
                onPick: (value) => saveProfile({ showcase: { background: value } }),
              }),
          },
          t().background,
        ),
        card
          ? el(
              "button",
              { class: "text-button", type: "button", onclick: () => void saveProfile({ showcase: { cardId: null } }) },
              t().removeCard,
            )
          : null,
      )
    : null;

  return el("div", { class: "showcase-view" }, stage, tools);
}

/** Janela para escolher uma das suas cartas para o mostruário. */
function openCardPicker(options: {
  cards: Card[];
  raritiesById: Map<string, Rarity>;
  current: string | null;
  onPick: (cardId: string) => Promise<void>;
}) {
  const status = el("p", { class: "picker__status muted", role: "status" });
  const search = el("input", { type: "search", class: "picker__search", placeholder: t().searchCard, ariaLabel: t().searchCard });
  const grid = el("div", { class: "picker__cards" });
  const closeButton = el("button", { class: "icon-button overlay__close", type: "button", ariaLabel: t().close }, "✕");

  let busy = false;
  const draw = () => {
    const term = search.value.trim().toLowerCase();
    const list = options.cards.filter((card) => card.name.toLowerCase().includes(term));
    grid.replaceChildren(
      ...(list.length
        ? list.map((card) => {
            const rarity = options.raritiesById.get(card.rarity)!;
            const button = el(
              "button",
              {
                class: `picker__card ${card.id === options.current ? "is-active" : ""}`,
                type: "button",
                onclick: async () => {
                  if (busy) return;
                  busy = true;
                  status.textContent = t().saving;
                  try {
                    await options.onPick(card.id);
                    close();
                  } catch (error) {
                    status.textContent = error instanceof Error ? error.message : t().saveError;
                  } finally {
                    busy = false;
                  }
                },
              },
              cardElement(card, { rarity, owned: true }),
              el("span", {}, card.name),
            );
            button.setAttribute("aria-pressed", String(card.id === options.current));
            return button;
          })
        : [el("p", { class: "muted" }, options.cards.length ? t().noCardWithName : t().noCardsYet)]),
    );
  };
  search.addEventListener("input", draw);
  draw();

  const overlay = el(
    "div",
    { class: "overlay", role: "dialog", ariaModal: "true", ariaLabel: t().pickCardTitle },
    closeButton,
    el("div", { class: "picker picker--wide" }, el("h2", {}, t().pickCardTitle), search, grid, status),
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
  search.focus();
}
