import type { Album, AlbumLayout, Card, Rarity, SlotLayout } from "./api";
import { paintBackground } from "./backgrounds";
import { cardElement, el } from "./card";
import { pick, t } from "./i18n";

// Página de um álbum. Cada pessoa arruma as cartas do seu jeito (posição e tamanho).
// Coordenadas em % da LARGURA da página (proporção 4:3, então y vai até 75). No CSS
// elas viram unidades cqw, por isso a arrumação escala com a tela.

export const pageHeight = 75;
const cardRatio = 1.4;
const minWidth = 4;
const maxWidth = 60;
const gap = 3;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round = (value: number) => Math.round(value * 100) / 100;

/** Vagas do álbum: o id de cada carta e "#n" para as vagas ainda sem carta. */
export function slotKeys(album: Album) {
  const keys = [...album.cards];
  for (let index = album.cards.length; index < album.size; index++) keys.push(`#${index + 1}`);
  return keys;
}

/** Grade centralizada com as maiores cartas que couberem na página. */
export function defaultLayout(keys: string[]): AlbumLayout {
  const count = Math.max(1, keys.length);
  let best = { cols: 1, rows: count, w: 0 };
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const w = Math.min((100 - gap * (cols + 1)) / cols, (pageHeight - gap * (rows + 1)) / (rows * cardRatio));
    if (w > best.w) best = { cols, rows, w };
  }
  const w = clamp(Math.min(best.w, 30), minWidth, maxWidth);
  const h = w * cardRatio;
  const x0 = (100 - (best.cols * w + (best.cols - 1) * gap)) / 2;
  const y0 = (pageHeight - (best.rows * h + (best.rows - 1) * gap)) / 2;

  return Object.fromEntries(
    keys.map((key, index) => {
      const col = index % best.cols;
      const row = Math.floor(index / best.cols);
      const slot = { x: round(x0 + col * (w + gap)), y: round(y0 + row * (h + gap)), w: round(w), z: index };
      return [key, slot];
    }),
  );
}

/** Arrumação salva + vagas novas (cartas adicionadas depois) no lugar padrão. */
function mergeLayout(keys: string[], saved: AlbumLayout | undefined): AlbumLayout {
  const base = defaultLayout(keys);
  if (!saved) return base;
  // fit: arrumações antigas (página mais alta) voltam para dentro da página.
  return Object.fromEntries(keys.map((key) => [key, saved[key] ? fit({ ...saved[key] }) : base[key]!]));
}

function fit(slot: SlotLayout): SlotLayout {
  const w = clamp(slot.w, minWidth, maxWidth);
  return {
    w: round(w),
    x: round(clamp(slot.x, 0, 100 - w)),
    y: round(clamp(slot.y, 0, pageHeight - w * cardRatio)),
    z: slot.z,
  };
}

type AlbumPageOptions = {
  album: Album;
  cardsById: Map<string, Card>;
  raritiesById: Map<string, Rarity>;
  owned: Map<string, { quantity: number }>;
  saved: AlbumLayout | undefined;
  /** Fundo da página: "#rrggbb", "preset:<id>" ou null (padrão). */
  background: string | null;
  /** false = álbum de outra pessoa (só visualização). */
  editable: boolean;
  /** Carta para destacar (vinda do "Ver álbum" da carta). */
  highlight?: string;
  onBack: () => void;
  onOpenCard: (card: Card) => void;
  /** Salva a arrumação (null = automática). */
  onSave: (layout: AlbumLayout | null) => Promise<void>;
  /** Abre a escolha de fundo. */
  onEditBackground: () => void;
  /** Quadro do prêmio por completar o álbum. */
  reward: HTMLElement;
};

export function albumPage(options: AlbumPageOptions) {
  const { album, cardsById, raritiesById, owned } = options;
  const keys = slotKeys(album);
  let layout = mergeLayout(keys, options.saved);
  let editing = false;
  let backup: AlbumLayout = layout;

  const have = album.cards.filter((id) => owned.has(id)).length;
  // Vaga "Em breve" não conta como falta.
  const total = album.cards.length;
  const soon = album.size - total;
  const percent = total ? Math.round((have / total) * 100) : 0;

  const page = paintBackground(el("div", { class: "album-page", role: "list", ariaLabel: t().albumSlots(pick(album.title, album.titleEn)) }), options.background);
  const slots = new Map<string, HTMLElement>();

  const place = (key: string) => {
    const slot = layout[key]!;
    const node = slots.get(key)!;
    node.style.left = `calc(${slot.x} * 1cqw)`;
    node.style.top = `calc(${slot.y} * 1cqw)`;
    node.style.width = `calc(${slot.w} * 1cqw)`;
    node.style.zIndex = String(slot.z + 1);
  };

  const bringToFront = (key: string) => {
    const top = Math.max(...Object.values(layout).map((slot) => slot.z));
    if (layout[key]!.z === top) return;
    if (top >= 990) {
      // Reorganiza os níveis para não passar do limite.
      Object.entries(layout)
        .sort(([, a], [, b]) => a.z - b.z)
        .forEach(([, slot], index) => (slot.z = index));
      keys.forEach(place);
    }
    layout[key]!.z = Math.max(...Object.values(layout).map((slot) => slot.z)) + 1;
    place(key);
  };

  keys.forEach((key, index) => {
    const card = cardsById.get(key);
    const rarity = card ? raritiesById.get(card.rarity) : undefined;
    const has = Boolean(card && owned.has(card.id));
    const number = `#${String(index + 1).padStart(2, "0")}`;

    const content =
      card && rarity
        ? cardElement(card, { rarity, owned: has, interactive: false, sharp: true })
        : el("div", { class: "album-slot__empty" }, el("span", {}, number), el("small", {}, t().comingSoon));

    const node = el(
      "div",
      {
        class: `album-slot ${card ? "" : "album-slot--empty"} ${has ? "is-owned" : ""} ${options.highlight === key ? "is-highlight" : ""}`,
        role: "listitem",
        tabIndex: 0,
        ariaLabel: card ? (has ? card.name : t().slotMissing(number)) : t().slotSoon(number),
      },
      content,
      el("span", { class: "album-slot__resize", ariaHidden: "true" }),
    );
    slots.set(key, node);
    page.append(node);
    place(key);

    node.addEventListener("click", () => {
      if (!editing && card) options.onOpenCard(card);
    });

    // Arrastar (mover) ou puxar o canto (tamanho), com mouse ou toque.
    node.addEventListener("pointerdown", (event) => {
      if (!editing || event.button > 0) return;
      event.preventDefault();
      try {
        node.setPointerCapture(event.pointerId);
      } catch {
        // Sem captura (raro): o arraste continua enquanto o ponteiro estiver sobre a carta.
      }
      node.focus({ preventScroll: true });
      bringToFront(key);

      const resizing = (event.target as HTMLElement).closest(".album-slot__resize") !== null;
      const unit = page.clientWidth / 100;
      const start = { px: event.clientX, py: event.clientY, ...layout[key]! };
      node.classList.add("is-dragging");

      const onMove = (move: PointerEvent) => {
        const dx = (move.clientX - start.px) / unit;
        const dy = (move.clientY - start.py) / unit;
        const current = layout[key]!;
        if (resizing) {
          const limit = Math.min(maxWidth, 100 - start.x, (pageHeight - start.y) / cardRatio);
          current.w = round(clamp(start.w + Math.max(dx, dy / cardRatio), minWidth, limit));
        } else {
          layout[key] = fit({ ...current, x: start.x + dx, y: start.y + dy });
        }
        place(key);
      };
      const onUp = () => {
        node.classList.remove("is-dragging");
        node.removeEventListener("pointermove", onMove);
        node.removeEventListener("pointerup", onUp);
        node.removeEventListener("pointercancel", onUp);
      };
      node.addEventListener("pointermove", onMove);
      node.addEventListener("pointerup", onUp);
      node.addEventListener("pointercancel", onUp);
    });

    // Teclado: setas movem, + e - mudam o tamanho (Shift = passo maior).
    node.addEventListener("keydown", (event) => {
      if (!editing) {
        if ((event.key === "Enter" || event.key === " ") && card) {
          event.preventDefault();
          options.onOpenCard(card);
        }
        return;
      }
      const step = event.shiftKey ? 5 : 1;
      const current = layout[key]!;
      const moves: Record<string, Partial<SlotLayout>> = {
        ArrowLeft: { x: current.x - step },
        ArrowRight: { x: current.x + step },
        ArrowUp: { y: current.y - step },
        ArrowDown: { y: current.y + step },
        "+": { w: current.w + step },
        "=": { w: current.w + step },
        "-": { w: current.w - step },
      };
      const change = moves[event.key];
      if (!change) return;
      event.preventDefault();
      layout[key] = fit({ ...current, ...change });
      bringToFront(key);
      place(key);
    });
  });

  // ---------------------------------------------------------------- barra de ações
  const status = el("span", { class: "album-toolbar__status", role: "status" });
  const editButton = el("button", { class: "button button--primary", type: "button", hidden: !options.editable }, t().arrange);
  const backgroundButton = el(
    "button",
    { class: "button", type: "button", hidden: !options.editable, onclick: () => options.onEditBackground() },
    t().background,
  );
  const autoButton = el("button", { class: "button", type: "button" }, t().autoArrange);
  const cancelButton = el("button", { class: "button", type: "button" }, t().cancel);
  const saveButton = el("button", { class: "button button--primary", type: "button" }, t().save);
  const editTools = el("div", { class: "album-toolbar__edit", hidden: true }, autoButton, cancelButton, saveButton);
  const hint = el(
    "p",
    { class: "album-hint muted", hidden: true },
    t().arrangeHint,
  );

  const setEditing = (value: boolean) => {
    editing = value;
    page.classList.toggle("is-editing", value);
    editButton.hidden = value;
    backgroundButton.hidden = value;
    editTools.hidden = !value;
    hint.hidden = !value;
    status.textContent = "";
  };

  editButton.addEventListener("click", () => {
    backup = structuredClone(layout);
    setEditing(true);
  });
  cancelButton.addEventListener("click", () => {
    layout = backup;
    keys.forEach(place);
    setEditing(false);
  });
  autoButton.addEventListener("click", () => {
    layout = defaultLayout(keys);
    keys.forEach(place);
  });
  saveButton.addEventListener("click", async () => {
    saveButton.disabled = true;
    status.textContent = t().saving;
    try {
      const isDefault = JSON.stringify(layout) === JSON.stringify(defaultLayout(keys));
      await options.onSave(isDefault ? null : layout);
      setEditing(false);
      status.textContent = t().arrangementSaved;
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : t().saveError;
    } finally {
      saveButton.disabled = false;
    }
  });

  const view = el(
    "section",
    { class: "album-view" },
    el(
      "div",
      { class: "album-head" },
      el("button", { class: "text-button album-head__back", type: "button", onclick: options.onBack }, t().backToAlbums),
      el("h2", {}, pick(album.title, album.titleEn)),
      album.description ? el("p", { class: "muted" }, pick(album.description, album.descriptionEn)) : null,
      el(
        "div",
        { class: "progress album-head__progress", title: t().albumProgress(have, total) },
        el("div", { class: "progress__label" }, el("span", {}, t().albumLabel), el("strong", {}, `${have}/${total}`), el("span", { class: "muted" }, soon ? t().soonCount(soon) : `${percent}%`)),
        el("div", { class: "progress__bar" }, el("span", { style: `width:${percent}%` })),
      ),
      el("div", { class: "album-toolbar" }, editButton, backgroundButton, editTools, status),
      hint,
    ),
    options.reward,
    el("div", { class: "album-page-wrap" }, page),
  );

  if (options.highlight && slots.has(options.highlight)) {
    requestAnimationFrame(() => slots.get(options.highlight!)!.scrollIntoView({ block: "center", behavior: "smooth" }));
  }
  return view;
}

/** Lista de álbuns com o progresso da pessoa em cada um. */
export function albumList(
  albums: Album[],
  owned: Map<string, unknown>,
  onOpen: (album: Album) => void,
  backgroundOf: (album: Album) => string | null = () => null,
) {
  if (!albums.length) {
    return el("p", { class: "empty" }, t().noAlbums);
  }
  return el(
    "section",
    { class: "album-list" },
    ...albums.map((album) => {
      const have = album.cards.filter((id) => owned.has(id)).length;
      const total = album.cards.length;
      const soon = album.size - total;
      const percent = total ? Math.round((have / total) * 100) : 0;
      return el(
        "button",
        { class: `album-tile ${!soon && have === total ? "is-complete" : ""}`, type: "button", onclick: () => onOpen(album) },
        paintBackground(el("span", { class: "album-tile__cover", ariaHidden: "true" }, "📒"), backgroundOf(album)),
        el("strong", {}, pick(album.title, album.titleEn)),
        album.description ? el("span", { class: "muted album-tile__desc" }, pick(album.description, album.descriptionEn)) : null,
        el(
          "span",
          { class: "album-tile__progress" },
          el("span", { class: "progress__bar" }, el("span", { style: `width:${percent}%` })),
          el("span", {}, `${have}/${total}${soon ? ` ${t().soonCount(soon)}` : ""}`),
        ),
      );
    }),
  );
}
