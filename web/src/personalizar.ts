import type { Album, Card, Look, Piece, PieceKind, ProfileData, ProfileSettings, Rarity, TitleReward } from "./api";
import { backgroundChoices, usableBackgrounds } from "./backgrounds";
import { cardElement, el } from "./card";
import { pick, t } from "./i18n";
import { applyAccent, applyPattern, isTestPiece, photoElement, piecesOf, rarityProgress, titlesOf } from "./pecas";
import { profileHead, showcaseStage } from "./profile";

// Tela "Personalizar": em cima (ou ao lado) o perfil de verdade, mudando na hora; embaixo, as escolhas.
// Nada é salvo até tocar em "Salvar". Item bloqueado aparece na prévia, mas não dá para salvar com ele.

export type Slot = "leftId" | "cardId" | "rightId";

export const slotName = (slot: Slot) => ({ leftId: t().slotLeft, cardId: t().slotCenter, rightId: t().slotRight })[slot];

/** Lugares que cada disposição mostra. As cartas dos outros lugares ficam guardadas. */
export const slotsOf = (layout: string): Slot[] => (layout === "uma" ? ["cardId"] : ["leftId", "cardId", "rightId"]);

export type ProfileUpdate = Partial<Omit<ProfileSettings, "showcase" | "look">> & {
  showcase?: Partial<ProfileSettings["showcase"]>;
  look?: Partial<Look>;
};

type Tab = "showcase" | "background" | "photo" | "title";

type CustomizeOptions = {
  data: ProfileData;
  albums: Album[];
  cardsById: Map<string, Card>;
  raritiesById: Map<string, Rarity>;
  /** Cartas da pessoa, sem as especiais (liberam peças). */
  obtained: Card[];
  /** Abre já escolhendo este lugar do mostruário. */
  slot?: Slot;
  onSave: (update: ProfileUpdate) => Promise<void>;
};

/** Só o que mudou, para não regravar o resto. */
function changes(before: ProfileSettings, after: ProfileSettings): ProfileUpdate {
  const changed = <T extends object>(from: T, to: T) =>
    Object.fromEntries(Object.entries(to).filter(([key, value]) => from[key as keyof T] !== value)) as Partial<T>;
  const update: ProfileUpdate = {};
  if (before.banner !== after.banner) update.banner = after.banner;
  if (before.avatar !== after.avatar) update.avatar = after.avatar;
  if (before.title !== after.title) update.title = after.title;
  const showcase = changed(before.showcase, after.showcase);
  if (Object.keys(showcase).length) update.showcase = showcase;
  const look = changed(before.look, after.look);
  if (Object.keys(look).length) update.look = look;
  return update;
}

export function openCustomize(options: CustomizeOptions) {
  const { data, albums, cardsById, raritiesById, obtained } = options;
  const ownedCards = obtained.length;
  const rarities = rarityProgress(obtained, cardsById.values());
  const draft = structuredClone(data.profile);
  const draftData: ProfileData = { ...data, profile: draft };
  const owned = data.collection.map((entry) => cardsById.get(entry.id)).filter((card) => card !== undefined);
  let tab: Tab = "showcase";
  let slot: Slot = options.slot ?? "cardId";
  let where: "banner" | "showcase" = "banner";
  let busy = false;
  const cache = new Map<string, HTMLElement>();

  const isLocked = (piece: Piece) =>
    Boolean((piece.cards && ownedCards < piece.cards) || (piece.everyRarity && rarities.have < rarities.total) || (piece.reward && !data.rewards.includes(piece.reward)));
  const chosen = () => (Object.keys(draft.look) as PieceKind[]).map((kind) => piecesOf(kind).find((piece) => piece.id === draft.look[kind]));
  const isDirty = () => Object.keys(changes(data.profile, draft)).length > 0;

  const preview = el("div", { class: "custom__preview" });
  const panel = el("div", { class: "custom__panel" });
  const tabs = el("div", { class: "custom__tabs", role: "tablist" });
  const foot = el("div", { class: "custom__foot" });
  const status = el("p", { role: "status" });

  // ---------------------------------------------------------------- prévia
  function drawPreview() {
    const { banner, head } = profileHead(draftData, albums);
    const stage = showcaseStage(draftData, { albums, cardsById, raritiesById, cache });
    const profile = applyAccent(el("div", { class: "custom__profile" }, banner, head, stage), draft.look);
    // A prévia é só para olhar.
    profile.inert = true;
    const { scrollTop } = preview;
    preview.replaceChildren(profile);
    preview.scrollTop = scrollTop;
    drawFoot();
  }

  /** Leva a prévia até a parte que está sendo mudada. */
  function scrollPreview() {
    const target = tab === "showcase" || (tab === "background" && where === "showcase") ? preview.querySelector(".showcase") : null;
    preview.scrollTop = target ? preview.scrollTop + target.getBoundingClientRect().top - preview.getBoundingClientRect().top - 12 : 0;
  }

  // ---------------------------------------------------------------- rodapé
  const cancelButton = el("button", { class: "button", type: "button", onclick: () => close() }, t().cancel);
  const saveButton = el("button", { class: "button button--primary", type: "button", onclick: () => void save() }, t().save);

  /** Mistura fundos e peças que a pessoa já tem. Só na prévia: cartas, foto e título não mudam. */
  const surpriseButton = el("button", { class: "button custom__surprise", type: "button", onclick: surprise }, t().surprise);
  function surprise() {
    if (busy) return;
    const any = <T>(options: T[]) => options[Math.floor(Math.random() * options.length)]!;
    for (const kind of Object.keys(draft.look) as PieceKind[]) {
      const usable = piecesOf(kind).filter((piece) => !isLocked(piece)).map((piece) => piece.id);
      // Moldura, estampa e cor também podem ficar sem nada.
      draft.look[kind] = any<string | null>(kind === "forma" || kind === "disposicao" ? usable : [null, ...usable]);
    }
    draft.banner = any(usableBackgrounds());
    draft.showcase.background = any(usableBackgrounds());
    drawPanel();
    drawPreview();
  }

  function drawFoot() {
    // Peça que já estava salva não trava, mesmo que tenha voltado a ficar bloqueada.
    const locked = chosen().some((piece) => piece && isLocked(piece) && data.profile.look[piece.kind] !== piece.id);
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
  function choices<T extends string | null>(current: T, items: { value: T; label: string; hint?: string; view?: HTMLElement; locked?: boolean }[], onPick: (value: T) => void) {
    const buttons = items.map(({ value, label, hint, view, locked }) => {
      const button = el(
        "button",
        { class: `picker__swatch ${value === current ? "is-active" : ""}`, type: "button" },
        view,
        el("span", { class: "picker__label" }, locked ? `🔒 ${label}` : label),
        hint ? el("small", {}, hint) : null,
      );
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

  function pieceChoices(kind: PieceKind, none: string | null, view: (look: Look) => HTMLElement, onPick?: () => void) {
    const looks = (id: string | null) => view({ ...draft.look, [kind]: id });
    return choices<string | null>(
      draft.look[kind],
      [
        ...(none ? [{ value: null, label: none, view: looks(null) }] : []),
        ...piecesOf(kind).filter((piece) => !isTestPiece(piece) || !isLocked(piece)).map((piece) => {
          const locked = isLocked(piece);
          return {
            value: piece.id,
            label: pick(piece.name, piece.nameEn),
            view: looks(piece.id),
            locked,
            hint: !locked ? undefined : piece.cards ? t().needCards(piece.cards, ownedCards) : piece.everyRarity ? t().needRarities(rarities.total, rarities.have) : t().needItem,
          };
        }),
      ],
      (value) => {
        draft.look[kind] = value;
        onPick?.();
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

  function showcasePanel() {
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
    ];
  }

  function backgroundPanel() {
    const value = where === "banner" ? draft.banner : draft.showcase.background;
    return [
      segmented([["banner", t().onBanner], ["showcase", t().onShowcase]], where, (next) => {
        where = next;
        drawPanel();
        scrollPreview();
      }),
      ...backgroundChoices({
        value,
        noneLabel: t().defaultOption,
        live: true,
        onPick: (next) => {
          if (where === "banner") draft.banner = next;
          else draft.showcase.background = next;
          drawPreview();
        },
      }),
      ...(piecesOf("estampa").length
        ? [
            el("h3", {}, t().pattern),
            pieceChoices("estampa", t().noPattern, (look) => applyPattern(el("span", { class: "custom__swatch-pattern" }), look)),
          ]
        : []),
    ];
  }

  function photoPanel() {
    const photo = (look: Look) => applyAccent(el("span", { class: "custom__swatch-photo" }, photoElement(data.user, draft.avatar, look)), look);
    const color = (look: Look) => {
      const piece = piecesOf("destaque").find((entry) => entry.id === look.destaque);
      return el("span", { class: "custom__swatch-color", style: `background:${piece?.color ?? "var(--panel-3)"}` });
    };
    // As miniaturas mostram a foto, a forma e a cor já escolhidas.
    const shapes = el("div");
    const frames = el("div");
    const drawMiniatures = () => {
      shapes.replaceChildren(pieceChoices("forma", null, photo, drawMiniatures));
      frames.replaceChildren(pieceChoices("moldura", t().noFrame, photo));
      // Sem escolha, a forma é o círculo.
      if (!draft.look.forma) shapes.querySelector("button")?.classList.add("is-active");
    };
    drawMiniatures();
    return [
      el("h3", {}, t().shape),
      shapes,
      el("h3", {}, t().frame),
      frames,
      el("h3", {}, t().accent),
      el("p", { class: "muted" }, t().accentHint),
      pieceChoices("destaque", t().defaultOption, color, drawMiniatures),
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
    const content = { showcase: showcasePanel, background: backgroundPanel, photo: photoPanel, title: titlePanel }[tab]();
    panel.replaceChildren(...content);
  }

  function drawTabs() {
    const items: [Tab, string][] = [
      ["showcase", t().tabShowcase],
      ["background", t().tabBackground],
      ["photo", t().tabPhoto],
      ["title", t().tabTitle],
    ];
    tabs.replaceChildren(
      ...items.map(([value, label]) => {
        const button = el("button", { class: `custom__tab ${value === tab ? "is-active" : ""}`, type: "button", role: "tab" }, label);
        button.setAttribute("aria-selected", String(value === tab));
        button.addEventListener("click", () => {
          tab = value;
          drawTabs();
          drawPanel();
          panel.scrollTop = 0;
          scrollPreview();
          tabs.querySelector<HTMLElement>(".is-active")?.focus();
        });
        return button;
      }),
    );
  }

  // ---------------------------------------------------------------- janela
  const closeButton = el("button", { class: "icon-button overlay__close", type: "button", ariaLabel: t().close, onclick: leave }, "✕");
  const overlay = el(
    "div",
    { class: "overlay overlay--custom", role: "dialog", ariaModal: "true", ariaLabel: t().customize },
    closeButton,
    el("div", { class: "custom" }, preview, el("div", { class: "custom__side" }, el("h2", {}, t().customize), tabs, panel), foot),
  );
  function close() {
    document.removeEventListener("keydown", onKey);
    overlay.classList.add("is-leaving");
    setTimeout(() => overlay.remove(), 220);
  }
  function onKey(event: KeyboardEvent) {
    if (event.key === "Escape") leave();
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
  tabs.querySelector("button")?.focus();
}

/** Desenho pequeno de cada disposição. */
function layoutIcon(layout: string) {
  const cards = layout === "uma" ? [true] : layout === "lado" ? [false, false, false] : [false, true, false];
  return el("span", { class: "custom__swatch-layout", ariaHidden: "true" }, ...cards.map((big) => el("i", { class: big ? "is-big" : "" })));
}
