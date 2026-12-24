import { albumList, albumPage } from "./album";
import { api, type Album, type AlbumLayout, type Card, type ProfileData, type ProfileSettings, type Rarity } from "./api";
import { attachWeather, weatherLayer } from "./clima";
import { paintBackground } from "./backgrounds";
import { attachGyro, cardElement, el, rarityText } from "./card";
import { pick, t } from "./i18n";
import { applyAccent, applyPattern, photoElement, titlesOf } from "./pecas";
import { openCustomize, pageLayer, slotName, slotsOf, type CustomizeStart, type ProfileUpdate, type Slot } from "./personalizar";

// Página de perfil: banner (some de cima para baixo), foto, o Display (um
// mostruário com até 3 cartas) e, abaixo, a seção Álbuns (arrumação livre + fundo).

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
  /** Chamado depois de salvar na tela "Personalizar". */
  onCustomized: () => void;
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
  const obtained = counted.filter((card) => owned.has(card.id));
  const ownedCards = obtained.length;

  const saveProfile = async (update: ProfileUpdate) => {
    const result = await api<{ profile: ProfileSettings }>("/api/profile", { method: "PUT", body: JSON.stringify(update) });
    options.onChange({ ...data, profile: result.profile });
  };

  const saveAlbum = async (album: Album, body: { layout?: AlbumLayout | null; background?: string | null }) => {
    const result = await api<{ layout: AlbumLayout; background: string | null }>(`/api/albums/${album.id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
    options.onChange({ ...data, albums: { ...data.albums, [album.id]: result } });
  };

  const customize = (start: CustomizeStart = {}) =>
    openCustomize({
      ...start,
      data,
      albums,
      cardsById,
      raritiesById,
      obtained,
      onSave: async (update) => {
        await saveProfile(update);
        options.onCustomized();
      },
      onSaveAlbum: async (album, layout, background) => {
        await saveAlbum(album, { layout, background });
        options.onCustomized();
      },
    });

  // ---------------------------------------------------------------- cabeçalho
  const { banner, head } = profileHead(data, albums, [
    data.isMe
      ? el("span", { class: "muted profile__privacy" }, data.profile.isPublic ? t().profileOpenBadge : t().profileClosedBadge)
      : null,
    el("span", { class: "profile__stats" }, t().cardsCount(ownedCards, totalCards)),
  ]);
  if (data.isMe) {
    head.append(el("div", { class: "profile__edit" }, el("button", { class: "button", type: "button", onclick: () => customize({ tab: "display" }) }, `🎨 ${t().customize}`)));
  }

  // ---------------------------------------------------------------- Álbuns
  let albumsContent: HTMLElement;
  const openAlbum = options.albumId ? albums.find((album) => album.id === options.albumId) : undefined;
  if (openAlbum) {
    const album = openAlbum;
    const saved = data.albums[album.id];
    albumsContent = albumPage({
      album,
      cardsById,
      raritiesById,
      owned,
      saved: saved?.layout,
      background: saved?.background ?? null,
      highlight: options.highlight,
      reward: rewardView(album, data, saveProfile, options.onWatch),
      onBack: () => options.onOpenAlbum(undefined),
      onOpenCard: options.onOpenCard,
    });
  } else {
    albumsContent = albumList(
      albums,
      owned,
      (album) => options.onOpenAlbum(album.id),
      (album) => data.albums[album.id]?.background ?? null,
    );
  }

  stopShowcaseGyro();
  stopShowcaseGyro = () => undefined;
  const page = el(
    "section",
    { class: `profile ${data.profile.pageBackground ? "has-fundo" : ""}` },
    pageLayer(data.profile.pageBackground),
    banner,
    head,
    el(
      "section",
      { class: "display" },
      el("div", { class: "display__head" }, el("h2", {}, t().display)),
      showcaseStage(data, {
        albums,
        cardsById,
        raritiesById,
        onOpenCard: options.onOpenCard,
        onEditSlot: data.isMe ? (slot) => customize({ tab: "display", slot }) : undefined,
        onCenter: (card) => (stopShowcaseGyro = attachGyro(card)),
      }),
    ),
    el(
      "section",
      { class: "display", id: "albuns" },
      el(
        "div",
        { class: "display__head" },
        el("h2", {}, t().albumsSection),
        data.isMe && albums.length
          ? el("button", { class: "button", type: "button", onclick: () => customize({ tab: "albuns" }) }, `🎨 ${t().customizeAlbum}`)
          : null,
      ),
      albumsContent,
    ),
  );
  return applyAccent(page, data.profile.look);
}

/** Banner, foto, nome e título. Usado no perfil e na prévia da tela "Personalizar". */
export function profileHead(data: ProfileData, albums: Album[], extra: (HTMLElement | null)[] = []) {
  const { profile, user } = data;
  const title = titlesOf(albums).find((reward) => reward.id === profile.title);
  return {
    banner: applyPattern(paintBackground(el("div", { class: "profile__banner", ariaHidden: "true" }), profile.banner), profile.look),
    head: el(
      "header",
      { class: "profile__head" },
      photoElement(user, profile.avatar, profile.look),
      el(
        "div",
        { class: "profile__who" },
        el("h1", {}, user.name),
        title ? el("span", { class: "profile__title" }, `🏅 ${pick(title.name, title.nameEn)}`) : null,
        user.username ? el("span", { class: "muted" }, `@${user.username}`) : null,
        // Texto da pessoa: vai como texto (textContent), nunca como HTML.
        profile.bio?.trim() ? el("p", { class: "profile__bio" }, profile.bio.trim()) : null,
        ...extra,
      ),
    ),
  };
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
      ? el("div", { class: "reward__preview", ariaHidden: "true" }, weatherLayer(reward.weather, reward.weatherPieces, 6))
      : el("span", { ariaHidden: "true" }, "🏅"),
    el("div", {}, el("strong", {}, t().rewardTitle), el("p", {}, t().rewardText(pick(reward.name, reward.nameEn), Boolean(reward.weather))), status),
    earned && data.isMe
      ? el("div", { class: "reward__actions" }, el("button", { class: "button", type: "button", onclick: () => onWatch(album) }, t().watchAgain), button)
      : null,
  );
}

// Giroscópio do mostruário (só um por vez: o perfil é redesenhado a cada mudança).
let stopShowcaseGyro: () => void = () => undefined;

type StageOptions = Pick<ProfilePageOptions, "albums" | "cardsById" | "raritiesById"> & {
  /** Sem ele, as cartas não abrem (prévia). */
  onOpenCard?: (card: Card) => void;
  /** Só para a dona: mostra o "+" nos lugares vazios e o "Trocar". */
  onEditSlot?: (slot: Slot) => void;
  onCenter?: (card: HTMLElement) => void;
  /** Guarda as cartas já desenhadas, para a prévia não piscar a cada mudança. */
  cache?: Map<string, HTMLElement>;
};

/** Mostruário: até 3 cartas sobre o fundo escolhido, na disposição escolhida (padrão: pódio). */
export function showcaseStage(data: ProfileData, { albums, cardsById, raritiesById, onOpenCard, onEditSlot, onCenter, cache }: StageOptions) {
  const { showcase, look } = data.profile;
  const layout = look.disposicao ?? "podio";
  const cardAt = (slot: Slot) => (showcase[slot] ? cardsById.get(showcase[slot]) : undefined);

  const place = (slot: Slot) => {
    const card = cardAt(slot);
    const rarity = card ? raritiesById.get(card.rarity) : undefined;
    const center = slot === "cardId";
    const className = `showcase__slot ${center ? "is-center" : ""}`;
    if (!card || !rarity) {
      // Lugar vazio: a dona vê o "+"; para os outros, ele não aparece e as cartas se juntam no centro.
      return onEditSlot
        ? el(
            "div",
            { class: className },
            el("button", { class: "showcase__add", type: "button", ariaLabel: t().addSlot(slotName(slot)), onclick: () => onEditSlot(slot) }, "+"),
          )
        : null;
    }
    const big = center && layout !== "lado";
    const key = `${card.id}:${big}`;
    const view =
      cache?.get(key) ?? cardElement(card, { rarity, owned: true, interactive: center && Boolean(onOpenCard), size: big ? "large" : "thumb", sharp: true });
    cache?.set(key, view);
    // Só a do meio segue a inclinação do celular.
    if (center) onCenter?.(view);
    return el(
      "div",
      { class: className },
      onOpenCard
        ? el("button", { class: "showcase__card", type: "button", ariaLabel: t().viewCard(card.name), onclick: () => onOpenCard(card) }, view)
        : el("div", { class: "showcase__card" }, view),
      el(
        "p",
        { class: "showcase__caption" },
        el("strong", {}, card.name),
        el("span", { style: rarityText(rarity.color) }, `${rarity.symbol} ${pick(rarity.name, rarity.nameEn)}`),
      ),
      onEditSlot
        ? el("button", { class: "showcase__change", type: "button", ariaLabel: `${t().changeSlot}: ${slotName(slot)}`, onclick: () => onEditSlot(slot) }, t().changeSlot)
        : null,
    );
  };

  const stage = applyPattern(paintBackground(el("div", { class: "showcase" }), showcase.background), look, "estampa-display");
  const visible = slotsOf(layout);
  const slots = visible.map(place).filter((node) => node !== null);
  if (slots.length) stage.append(el("div", { class: `showcase__row showcase__row--${layout}` }, ...slots));
  if (!visible.some(cardAt)) stage.append(el("p", { class: "showcase__empty" }, data.isMe ? t().showcaseEmptyMe : t().showcaseEmptyOther));

  // Clima: só com a carta do meio de uma coleção que a pessoa completou.
  const card = cardAt("cardId");
  const album = card ? albums.find((entry) => entry.cards.includes(card.id)) : undefined;
  if (album?.reward.weather && data.rewards.includes(album.reward.id)) attachWeather(stage, album.reward.weather, album.reward.weatherPieces);
  return stage;
}
