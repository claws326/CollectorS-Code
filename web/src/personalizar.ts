import { albumPage } from "./album";
import type { Album, AlbumLayout, Card, Look, LookKey, Piece, PieceKind, ProfileData, ProfileSettings, Rarity, TitleReward } from "./api";
import { backgroundChoices, paintBackground, usableBackgrounds } from "./backgrounds";
import { cardElement, el } from "./card";
import { colorControl } from "./cor";
import { pick, t } from "./i18n";
import { accentOf, applyAccent, applyPattern, isAccentColor, isTestPiece, photoElement, piecesOf, shapeIcon, titlesOf } from "./pecas";
import { profileHead, showcaseStage } from "./profile";

// Tela "Personalizar": de um lado o perfil de verdade, mudando na hora; do outro, as escolhas.
// Menu em dois níveis: Coleção (Display, Álbuns) e Perfil (Fundo, Título, Banner, Descrição, Foto).
// Nada é salvo até tocar em "Salvar". Item bloqueado aparece na prévia, mas não dá para salvar com ele.
// O álbum abre em tela cheia: "Salvar" grava e volta ao perfil; "Cancelar" volta para este menu.

export type Slot = "leftId" | "cardId" | "rightId";

export const slotName = (slot: Slot) => ({ leftId: t().slotLeft, cardId: t().slotCenter, rightId: t().slotRight })[slot];

/** Lugares que cada disposição mostra. As cartas dos outros lugares ficam guardadas. */
export const slotsOf = (layout: string): Slot[] => (layout === "uma" ? ["cardId"] : ["leftId", "cardId", "rightId"]);

export type ProfileUpdate = Partial<Omit<ProfileSettings, "showcase" | "look">> & {
  showcase?: Partial<ProfileSettings["showcase"]>;
  look?: Partial<Look>;
};

type Section = "colecao" | "perfil";
type Tab = "display" | "albuns" | "fundo" | "titulo" | "banner" | "descricao" | "foto";

const tabsOf: Record<Section, Tab[]> = {
  colecao: ["display", "albuns"],
  perfil: ["fundo", "titulo", "banner", "descricao", "foto"],
};

/** Por onde a tela abre. */
export type CustomizeStart = { tab?: Tab; slot?: Slot };

type CustomizeOptions = CustomizeStart & {
  data: ProfileData;
  albums: Album[];
  cardsById: Map<string, Card>;
  raritiesById: Map<string, Rarity>;
  /** Cartas da pessoa, sem as especiais (liberam peças). */
  obtained: Card[];
  onSave: (update: ProfileUpdate) => Promise<void>;
  /** Grava a arrumação e o fundo de um álbum. */
  onSaveAlbum: (album: Album, layout: AlbumLayout | null, background: string | null) => Promise<void>;
};

/** Limite da descrição (o servidor confere de novo). */
const bioMax = 100;

/** Só o que mudou, para não regravar o resto. */
function changes(before: ProfileSettings, after: ProfileSettings): ProfileUpdate {
  const changed = <T extends object>(from: T, to: T) =>
    Object.fromEntries(Object.entries(to).filter(([key, value]) => from[key as keyof T] !== value)) as Partial<T>;
  const update: ProfileUpdate = {};
  if (before.banner !== after.banner) update.banner = after.banner;
  if (before.avatar !== after.avatar) update.avatar = after.avatar;
  if (before.title !== after.title) update.title = after.title;
  if (before.pageBackground !== after.pageBackground) update.pageBackground = after.pageBackground;
  if ((before.bio ?? "") !== (after.bio ?? "").trim()) update.bio = after.bio?.trim() || null;
  const showcase = changed(before.showcase, after.showcase);
  if (Object.keys(showcase).length) update.showcase = showcase;
  const look = changed(before.look, after.look);
  if (Object.keys(look).length) update.look = look;
  return update;
}

const kindOf = (key: LookKey): PieceKind => (key === "estampa-display" ? "estampa" : key);

export function openCustomize(options: CustomizeOptions) {
  const { data, albums, cardsById, raritiesById, obtained } = options;
  const ownedCards = obtained.length;
  const draft = structuredClone(data.profile);
  const draftData: ProfileData = { ...data, profile: draft };
  const owned = data.collection.map((entry) => cardsById.get(entry.id)).filter((card) => card !== undefined);
  const ownedMap = new Map(data.collection.map((entry) => [entry.id, entry]));
  let tab: Tab = options.tab ?? "display";
  let section: Section = tabsOf.colecao.includes(tab) ? "colecao" : "perfil";
  let slot: Slot = options.slot ?? "cardId";
  let busy = false;
  const cache = new Map<string, HTMLElement>();

  const isLocked = (piece: Piece) => Boolean((piece.cards && ownedCards < piece.cards) || (piece.reward && !data.rewards.includes(piece.reward)));
  const chosen = () =>
    (Object.keys(draft.look) as LookKey[]).map((key) => piecesOf(kindOf(key)).find((piece) => piece.id === draft.look[key])).filter((piece) => piece !== undefined);
  const isDirty = () => Object.keys(changes(data.profile, draft)).length > 0;

  const preview = el("div", { class: "custom__preview" });
  const panel = el("div", { class: "custom__panel" });
  const sections = el("div", { class: "custom__tabs", role: "tablist", ariaLabel: t().customize });
  const tabs = el("div", { class: "custom__tabs custom__tabs--sub", role: "tablist" });
  const foot = el("div", { class: "custom__foot" });
  const status = el("p", { role: "status" });

  // ---------------------------------------------------------------- prévia
  function drawPreview() {
    const { banner, head } = profileHead(draftData, albums);
    const stage = showcaseStage(draftData, { albums, cardsById, raritiesById, cache });
    const profile = applyAccent(el("div", { class: "custom__profile" }, pageLayer(draft.pageBackground), banner, head, stage), draft.look);
    // A prévia é só para olhar.
    profile.inert = true;
    const { scrollTop } = preview;
    preview.replaceChildren(profile);
    preview.scrollTop = scrollTop;
    drawFoot();
  }

  /** Leva a prévia até a parte que está sendo mudada. */
  function scrollPreview() {
    const target = tab === "display" ? preview.querySelector(".showcase") : null;
    preview.scrollTop = target ? preview.scrollTop + target.getBoundingClientRect().top - preview.getBoundingClientRect().top - 12 : 0;
  }

  // ---------------------------------------------------------------- rodapé
  const cancelButton = el("button", { class: "button", type: "button", onclick: () => close() }, t().cancel);
  const saveButton = el("button", { class: "button button--primary", type: "button", onclick: () => void save() }, t().save);

  /** Mistura fundos e peças que a pessoa já tem. Só na prévia: cartas, foto, título e descrição não mudam. */
  const surpriseButton = el("button", { class: "button custom__surprise", type: "button", onclick: surprise }, t().surprise);
  function surprise() {
    if (busy) return;
    const any = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]!;
    for (const key of Object.keys(draft.look) as LookKey[]) {
      const usable = piecesOf(kindOf(key)).filter((piece) => !isLocked(piece)).map((piece) => piece.id);
      // Moldura, estampa e cor também podem ficar sem nada.
      draft.look[key] = any<string | null>(key === "forma" || key === "disposicao" ? usable : [null, ...usable]);
    }
    draft.banner = any(usableBackgrounds());
    draft.showcase.background = any(usableBackgrounds());
    draft.pageBackground = any<string | null>([null, ...usableBackgrounds()]);
    drawPanel();
    drawPreview();
  }

  function drawFoot() {
    // Peça que já estava salva não trava, mesmo que tenha voltado a ficar bloqueada.
    const locked = chosen().some((piece) => isLocked(piece) && !Object.values(data.profile.look).includes(piece.id));
    status.textContent = locked ? t().lockedChosen : "";
    saveButton.disabled = busy || locked || !isDirty();
    foot.replaceChildren(surpriseButton, status, cancelButton, saveButton);
  }

  async function save() {
    if (busy) return;
    busy = true;
    drawFoot();
    status.textContent = t().saving;
    try {
      await options.onSave(changes(data.profile, draft));
      close();
    } catch (error) {
      busy = false;
      drawFoot();
      status.textContent = error instanceof Error ? error.message : t().saveError;
    }
  }

  /** Fechar no ✕ ou no Esc: com mudança não salva, pergunta antes. */
  function leave() {
    if (busy) return;
    if (!isDirty()) return close();
    status.textContent = t().leaveTitle;
    const keep = el("button", { class: "button", type: "button", onclick: drawFoot }, t().keepEditing);
    foot.replaceChildren(status, keep, el("button", { class: "button button--danger", type: "button", onclick: () => close() }, t().leave));
    keep.focus();
  }

  // ---------------------------------------------------------------- escolhas
  /** Grupo de opções: tocar muda a prévia na hora. */
  function choices<T extends string | null>(
    current: T,
    items: { value: T; label: string; hint?: string; view?: HTMLElement; locked?: boolean; iconOnly?: boolean }[],
    onPick: (value: T) => void,
  ) {
    const buttons = items.map(({ value, label, hint, view, locked, iconOnly }) => {
      const text = locked ? `🔒 ${label}` : label;
      const button = el(
        "button",
        { class: `picker__swatch ${iconOnly ? "picker__swatch--icon" : ""} ${value === current ? "is-active" : ""}`, type: "button", title: hint ? `${text}. ${hint}` : text },
        view,
        iconOnly ? null : el("span", { class: "picker__label" }, text),
        hint && !iconOnly ? el("small", {}, hint) : null,
      );
      if (iconOnly) button.setAttribute("aria-label", text);
      button.setAttribute("aria-pressed", String(value === current));
      button.addEventListener("click", () => {
        buttons.forEach((other) => {
          other.classList.toggle("is-active", other === button);
          other.setAttribute("aria-pressed", String(other === button));
        });
        onPick(value);
        drawPreview();
      });
      return button;
    });
    return el("div", { class: "picker__grid" }, ...buttons);
  }

  function pieceChoices(key: LookKey, none: string | null, view: (look: Look) => HTMLElement, extra: { onPick?: () => void; iconOnly?: boolean } = {}) {
    const looks = (id: string | null) => view({ ...draft.look, [key]: id });
    return choices<string | null>(
      draft.look[key],
      [
        ...(none ? [{ value: null, label: none, view: looks(null), iconOnly: extra.iconOnly }] : []),
        ...piecesOf(kindOf(key))
          .filter((piece) => !isTestPiece(piece) || !isLocked(piece))
          .map((piece) => {
            const locked = isLocked(piece);
            return {
              value: piece.id,
              label: pick(piece.name, piece.nameEn),
              view: looks(piece.id),
              locked,
              iconOnly: extra.iconOnly,
              hint: locked && piece.cards ? t().needCards(piece.cards, ownedCards) : undefined,
            };
          }),
      ],
      (value) => {
        draft.look[key] = value;
        extra.onPick?.();
      },
    );
  }

  function segmented<T extends string>(items: [T, string][], current: T, onPick: (value: T) => void) {
    return el(
      "div",
      { class: "custom__where" },
      ...items.map(([value, label]) => {
        const button = el("button", { class: `custom__tab ${value === current ? "is-active" : ""}`, type: "button", onclick: () => onPick(value) }, label);
        button.setAttribute("aria-pressed", String(value === current));
        return button;
      }),
    );
  }

  const patternSwatch = (key: "estampa" | "estampa-display") => (look: Look) => applyPattern(el("span", { class: "custom__swatch-pattern" }), look, key);

  /** Fundos prontos ou cor, sempre na prévia. */
  const backgrounds = (value: string | null, noneLabel: string, onPick: (value: string | null) => void) =>
    backgroundChoices({
      value,
      noneLabel,
      live: true,
      onPick: (next) => {
        onPick(next);
        drawPreview();
      },
    });

  // Coleção → Display
  function displayPanel() {
    const layout = draft.look.disposicao ?? "podio";
    const visible = slotsOf(layout);
    if (!visible.includes(slot)) slot = "cardId";
    // A carta do meio vem primeiro: é a que mais representa a pessoa.
    const order = (["cardId", "leftId", "rightId"] as const).filter((entry) => visible.includes(entry));

    const search = el("input", { type: "search", class: "picker__search", placeholder: t().searchCard, ariaLabel: t().searchCard });
    const grid = el("div", { class: "picker__cards" });
    const put = (cardId: string | null) => {
      // A carta que já estava em outro lugar troca de lugar com a que sai.
      const other = cardId ? (["leftId", "cardId", "rightId"] as const).find((entry) => entry !== slot && draft.showcase[entry] === cardId) : undefined;
      if (other) draft.showcase[other] = draft.showcase[slot];
      draft.showcase[slot] = cardId;
      drawCards();
      drawPreview();
    };
    const option = (cardId: string | null, view: HTMLElement | null, label: string) => {
      const active = draft.showcase[slot] === cardId;
      const button = el("button", { class: `picker__card ${active ? "is-active" : ""}`, type: "button", onclick: () => put(cardId) }, view, el("span", {}, label));
      button.setAttribute("aria-pressed", String(active));
      return button;
    };
    const drawCards = () => {
      const term = search.value.trim().toLowerCase();
      const list = owned.filter((card) => card.name.toLowerCase().includes(term));
      grid.replaceChildren(
        ...(draft.showcase[slot] ? [option(null, el("span", { class: "showcase__add", ariaHidden: "true", style: "display:grid;place-items:center" }, "✕"), t().noCard)] : []),
        ...list.map((card) => option(card.id, cardElement(card, { rarity: raritiesById.get(card.rarity)!, owned: true }), card.name)),
        ...(list.length ? [] : [el("p", { class: "muted" }, owned.length ? t().noCardWithName : t().noCardsYet)]),
      );
    };
    search.addEventListener("input", drawCards);
    drawCards();

    return [
      el("h3", {}, t().layout),
      choices(
        layout,
        piecesOf("disposicao").map((piece) => ({ value: piece.id, label: pick(piece.name, piece.nameEn), view: layoutIcon(piece.id) })),
        (value) => {
          draft.look.disposicao = value;
          drawPanel();
        },
      ),
      order.length > 1
        ? segmented(order.map((entry) => [entry, slotName(entry)]), slot, (value) => {
            slot = value;
            drawPanel();
          })
        : el("h3", {}, slotName("cardId")),
      search,
      grid,
      el("h3", {}, t().displayBackground),
      ...backgrounds(draft.showcase.background, t().defaultOption, (value) => (draft.showcase.background = value)),
      el("h3", {}, t().displayPattern),
      pieceChoices("estampa-display", t().noPattern, patternSwatch("estampa-display")),
    ];
  }

  // Coleção → Álbuns
  function albumsPanel() {
    if (!albums.length) return [el("p", { class: "muted" }, t().noAlbums)];
    return [
      el("p", { class: "muted" }, t().albumsCustomizeHint),
      el(
        "div",
        { class: "custom__albums" },
        ...albums.map((album) => {
          const have = album.cards.filter((id) => ownedMap.has(id)).length;
          return el(
            "button",
            { class: "custom__album", type: "button", onclick: () => openAlbumEditor(album) },
            el("strong", {}, `📒 ${pick(album.title, album.titleEn)}`),
            el("span", { class: "muted" }, `${have}/${album.cards.length}`),
          );
        }),
      ),
    ];
  }

  // Perfil → Fundo
  function pagePanel() {
    return [el("p", { class: "muted" }, t().pageBackgroundHint), ...backgrounds(draft.pageBackground, t().defaultOption, (value) => (draft.pageBackground = value))];
  }

  // Perfil → Banner
  function bannerPanel() {
    return [
      el("h3", {}, t().bannerBackground),
      ...backgrounds(draft.banner, t().defaultOption, (value) => (draft.banner = value)),
      el("h3", {}, t().bannerPattern),
      pieceChoices("estampa", t().noPattern, patternSwatch("estampa")),
    ];
  }

  // Perfil → Descrição
  function bioPanel() {
    const input = el("textarea", { class: "custom__bio", maxLength: bioMax, rows: 3, ariaLabel: t().bio, placeholder: t().bioPlaceholder, value: draft.bio ?? "" });
    const counter = el("p", { class: "muted custom__bio-count", ariaLive: "polite" });
    const paint = () => (counter.textContent = t().bioCount([...input.value].length, bioMax));
    input.addEventListener("input", () => {
      // Uma linha só: a quebra de linha vira espaço (o servidor faz o mesmo).
      if (/[\r\n]/.test(input.value)) input.value = input.value.replace(/[\r\n]+/g, " ");
      draft.bio = input.value;
      paint();
      drawPreview();
    });
    paint();
    return [el("p", { class: "muted" }, t().bioHint), input, counter];
  }

  // Perfil → Foto
  function photoPanel() {
    const photo = (look: Look) => applyAccent(el("span", { class: "custom__swatch-photo" }, photoElement(data.user, draft.avatar, look)), look);
    const color = (look: Look) => el("span", { class: "custom__swatch-color", style: `background:${accentOf(look) ?? "var(--panel-3)"}` });
    // Os ícones de forma mostram a moldura escolhida, e as molduras, a forma escolhida.
    const shapes = el("div");
    const frames = el("div");
    const presets = el("div");
    const drawMiniatures = () => {
      shapes.replaceChildren(pieceChoices("forma", null, (look) => shapeIcon(look.forma ?? "circulo", look.moldura), { onPick: drawMiniatures, iconOnly: true }));
      frames.replaceChildren(pieceChoices("moldura", t().noFrame, photo, { onPick: drawMiniatures }));
      // Sem escolha, a forma é o círculo.
      if (!draft.look.forma) shapes.querySelector("button")?.classList.add("is-active");
    };
    const control = colorControl(accentOf(draft.look), (hex) => {
      draft.look.destaque = hex;
      // Cor livre: nenhuma das prontas fica marcada.
      presets.querySelectorAll<HTMLElement>(".is-active").forEach((button) => {
        button.classList.remove("is-active");
        button.setAttribute("aria-pressed", "false");
      });
      drawMiniatures();
      drawPreview();
    });
    const drawPresets = () =>
      presets.replaceChildren(
        pieceChoices("destaque", t().defaultOption, color, {
          onPick: () => {
            control.set(accentOf(draft.look));
            drawMiniatures();
          },
        }),
      );
    drawMiniatures();
    drawPresets();
    if (isAccentColor(draft.look.destaque)) presets.querySelector(".is-active")?.classList.remove("is-active");
    return [
      el("h3", {}, t().shape),
      shapes,
      el("h3", {}, t().frame),
      frames,
      el("h3", {}, t().accent),
      el("p", { class: "muted" }, t().accentHint),
      presets,
      el("h4", {}, t().customAccent),
      control.node,
      el("h3", {}, t().photo),
      ...backgroundChoices({
        value: draft.avatar,
        noneLabel: t().discordPhoto,
        live: true,
        onPick: (value) => {
          draft.avatar = value;
          drawMiniatures();
          drawPreview();
        },
      }),
    ];
  }

  // Perfil → Título
  function titlePanel() {
    const earned = titlesOf(albums).filter((reward) => data.rewards.includes(reward.id));
    const name = (reward: TitleReward) => `🏅 ${pick(reward.name, reward.nameEn)}`;
    return [
      choices<string | null>(draft.title, [{ value: null, label: t().noTitle }, ...earned.map((reward) => ({ value: reward.id, label: name(reward) }))], (value) => {
        draft.title = value;
      }),
      ...albums
        .filter((album) => !earned.includes(album.reward))
        .map((album) => el("p", { class: "muted" }, `🔒 ${name(album.reward)} · ${pick(album.title, album.titleEn)}. ${t().titleLocked}`)),
    ];
  }

  function drawPanel() {
    const content = { display: displayPanel, albuns: albumsPanel, fundo: pagePanel, titulo: titlePanel, banner: bannerPanel, descricao: bioPanel, foto: photoPanel }[tab]();
    panel.replaceChildren(...content);
  }

  const tabLabel = (value: Tab) =>
    ({
      display: t().tabDisplay,
      albuns: t().tabAlbums,
      fundo: t().tabPageBackground,
      titulo: t().tabTitle,
      banner: t().tabBanner,
      descricao: t().tabBio,
      foto: t().tabPhoto,
    })[value];

  function tabButton(label: string, active: boolean, onPick: () => void) {
    const button = el("button", { class: `custom__tab ${active ? "is-active" : ""}`, type: "button", role: "tab" }, label);
    button.setAttribute("aria-selected", String(active));
    button.addEventListener("click", onPick);
    return button;
  }

  function goTo(next: Tab) {
    tab = next;
    drawTabs();
    drawPanel();
    panel.scrollTop = 0;
    scrollPreview();
  }

  function drawTabs() {
    sections.replaceChildren(
      ...(["colecao", "perfil"] as const).map((value) =>
        tabButton(value === "colecao" ? t().sectionCollection : t().sectionProfile, value === section, () => {
          if (section === value) return;
          section = value;
          goTo(tabsOf[value][0]!);
          sections.querySelector<HTMLElement>(".is-active")?.focus();
        }),
      ),
    );
    tabs.replaceChildren(
      ...tabsOf[section].map((value) =>
        tabButton(tabLabel(value), value === tab, () => {
          goTo(value);
          tabs.querySelector<HTMLElement>(".is-active")?.focus();
        }),
      ),
    );
  }

  // ---------------------------------------------------------------- álbum em tela cheia
  function openAlbumEditor(album: Album) {
    if (busy) return;
    const saved = data.albums[album.id];
    const editorOverlay = el("div", { class: "overlay overlay--album-editor", role: "dialog", ariaModal: "true", ariaLabel: pick(album.title, album.titleEn) });
    const back = () => {
      document.removeEventListener("keydown", onEditorKey, true);
      editorOverlay.remove();
      overlay.hidden = false;
      panel.querySelector<HTMLElement>(".custom__album")?.focus();
    };
    function onEditorKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      // Com a janela de fundo aberta por cima, o Esc fecha só ela.
      if ([...document.querySelectorAll("body > .overlay")].pop() !== editorOverlay) return;
      event.stopImmediatePropagation();
      back();
    }
    editorOverlay.append(
      albumPage({
        album,
        cardsById,
        raritiesById,
        owned: ownedMap,
        saved: saved?.layout,
        background: saved?.background ?? null,
        onBack: back,
        onOpenCard: () => undefined,
        editor: {
          onCancel: back,
          onSave: async (layout, background) => {
            busy = true;
            try {
              // O que já foi mudado nas outras abas vai junto, para nada se perder ao voltar ao perfil.
              if (isDirty()) await options.onSave(changes(data.profile, draft));
              await options.onSaveAlbum(album, layout, background);
            } catch (error) {
              busy = false;
              throw error;
            }
            document.removeEventListener("keydown", onEditorKey, true);
            editorOverlay.remove();
            close();
          },
        },
      }),
    );
    overlay.hidden = true;
    document.addEventListener("keydown", onEditorKey, true);
    document.body.append(editorOverlay);
    requestAnimationFrame(() => editorOverlay.classList.add("is-open"));
    editorOverlay.querySelector<HTMLElement>(".album-toolbar button")?.focus();
  }

  // ---------------------------------------------------------------- janela
  const closeButton = el("button", { class: "icon-button overlay__close", type: "button", ariaLabel: t().close, onclick: leave }, "✕");
  const overlay = el(
    "div",
    { class: "overlay overlay--custom", role: "dialog", ariaModal: "true", ariaLabel: t().customize },
    closeButton,
    el("div", { class: "custom" }, preview, el("div", { class: "custom__side" }, el("h2", {}, t().customize), sections, tabs, panel), foot),
  );
  function close() {
    document.removeEventListener("keydown", onKey);
    overlay.classList.add("is-leaving");
    setTimeout(() => overlay.remove(), 220);
  }
  function onKey(event: KeyboardEvent) {
    if (event.key === "Escape" && !overlay.hidden) leave();
  }
  document.addEventListener("keydown", onKey);
  document.body.append(overlay);
  drawTabs();
  drawPanel();
  drawPreview();
  requestAnimationFrame(() => {
    overlay.classList.add("is-open");
    scrollPreview();
  });
  (tabs.querySelector<HTMLElement>(".is-active") ?? sections.querySelector<HTMLElement>("button"))?.focus();
}

/** Fundo atrás da página inteira do perfil (sem escolha, nada muda). */
export function pageLayer(value: string | null) {
  if (!value) return null;
  const layer = el("div", { class: "profile__fundo", ariaHidden: "true" });
  return paintBackground(layer, value);
}

/** Desenho pequeno de cada disposição. */
function layoutIcon(layout: string) {
  const cards = layout === "uma" ? [true] : layout === "lado" ? [false, false, false] : [false, true, false];
  return el("span", { class: "custom__swatch-layout", ariaHidden: "true" }, ...cards.map((big) => el("i", { class: big ? "is-big" : "" })));
}
