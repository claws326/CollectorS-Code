import { api, ApiError, type Album, type OpenedCard, type PackResult, type Rarity } from "./api";
import { cardBackElement, cardElement, el, logoSvg } from "./card";
import { pick, t } from "./i18n";
import { piecesOf } from "./pecas";
import { progressBar } from "./progress";
import { activityGuildId } from "./session";

type OpenPackOptions = {
  raritiesById: Map<string, Rarity>;
  albumsById: Map<string, Album>;
  /** Quantos pacotes a tela mostra (o servidor recusa o segundo de dois cliques juntos). */
  count: number;
  onOpened: (result: PackResult) => void;
  /** Cartas diferentes da pessoa agora, sem as especiais. */
  ownedCards: () => number;
  /** Primeiro pacote da pessoa: ocupa a tela toda, com título. */
  first?: boolean;
  /** O pacote já tinha sido aberto em outra tela: hora de atualizar esta. */
  onStale: () => void;
  /** Chamado ao fechar; opened = false se a pessoa fechou sem abrir. */
  onClosed?: (opened: boolean) => void;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Tela de abertura: pacote treme → rasga → cartas viradas → toque para revelar. */
export function openPackOverlay({ raritiesById, albumsById, count, onOpened, ownedCards, onStale, first = false, onClosed }: OpenPackOptions) {
  const status = el("p", { class: "pack-stage__hint" }, t().tapToOpen);
  const pack = el(
    "button",
    { class: "pack", type: "button", ariaLabel: t().openPack },
    el("span", { class: "pack__foil" }),
    el("span", { class: "pack__brand" }, logoSvg(), el("strong", {}, "CollectorS")),
    el("span", { class: "pack__tear" }),
  );
  const stage = el("div", { class: "pack-stage" }, first ? el("h1", { class: "pack-stage__title" }, t().firstPack) : null, pack, status);
  const closeButton = el("button", { class: "icon-button overlay__close", type: "button", ariaLabel: t().close }, "✕");
  const overlay = el("div", { class: `overlay overlay--pack ${first ? "overlay--first" : ""}`, role: "dialog", ariaModal: "true" }, closeButton, stage);

  let busy = false;
  let opened = false;
  const close = () => {
    if (busy) return;
    onClosed?.(opened);
    overlay.classList.add("is-leaving");
    setTimeout(() => overlay.remove(), 220);
  };
  closeButton.addEventListener("click", close);

  pack.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    pack.classList.add("is-shaking");
    status.textContent = t().opening;

    let result: PackResult;
    try {
      [result] = await Promise.all([
        api<PackResult>("/api/pack", {
          method: "POST",
          body: JSON.stringify({ guildId: activityGuildId(), expected: count }),
        }),
        wait(900),
      ]);
      opened = true;
      onOpened(result);
    } catch (error) {
      busy = false;
      if (error instanceof ApiError && error.status === 409) onStale();
      pack.classList.remove("is-shaking");
      status.textContent = error instanceof ApiError ? error.message : t().packError;
      status.classList.add("is-error");
      return;
    }

    pack.classList.remove("is-shaking");
    pack.classList.add("is-torn");
    await wait(650);

    revealCards(result.cards, result);
    busy = false;
  });

  /** Cartas novas, barra das repetidas, a coleção mais perto (ou completa) e, às vezes, uma estampa que liberou. */
  function summaryView({ summary, after }: PackResult) {
    const progress = after?.progress;
    const albumName = (id: string) => {
      const album = albumsById.get(id);
      return album ? pick(album.title, album.titleEn) : "";
    };
    const now = ownedCards();
    const unlocked = piecesOf("estampa").filter((piece) => piece.cards && piece.cards > now - summary.newCards && piece.cards <= now);
    return el(
      "ul",
      { class: "pack-summary", hidden: true },
      summary.newCards ? el("li", {}, t().summaryNew(summary.newCards)) : null,
      progress ? el("li", {}, t().summaryBar(Math.min(progress.points, progress.goal), progress.goal), progressBar(progress)) : null,
      summary.completed.length
        ? el("li", { class: "is-gold" }, t().summaryDone(albumName(summary.completed[0]!)))
        : summary.album
          ? el("li", {}, t().summaryAlbum(albumName(summary.album.id), summary.album.have, summary.album.total))
          : null,
      ...unlocked.map((piece) => el("li", { class: "is-gold" }, t().newPattern(pick(piece.name, piece.nameEn)))),
    );
  }

  function revealCards(opened: OpenedCard[], result: PackResult) {
    const summary = summaryView(result);
    const hint = el("p", { class: "pack-stage__hint" }, t().tapEach);
    const row = el("div", { class: "reveal-row" });
    const done = el("button", { class: "button button--primary", type: "button", hidden: true }, t().seeInInventory);
    done.addEventListener("click", close);

    let flipped = 0;
    opened.forEach(({ quantity, card }, index) => {
      const rarity = raritiesById.get(card.rarity);
      if (!rarity) return;

      const front = cardElement(card, { rarity, owned: true, interactive: true, size: "large" });
      front.classList.add("flip__front");
      const back = cardBackElement();
      back.classList.add("flip__back");

      const flip = el(
        "button",
        { class: "flip", type: "button", ariaLabel: t().reveal(index + 1), style: `--delay:${index * 120}ms;--rarity:${rarity.color}` },
        el("div", { class: "flip__body" }, back, front),
        el(
          "div",
          { class: "flip__caption" },
          el("strong", {}, card.name),
          el("span", {}, `${rarity.symbol} ${pick(rarity.name, rarity.nameEn)}`),
          el("span", { class: quantity === 1 ? "flip__tag flip__tag--new" : "flip__tag" }, quantity === 1 ? t().newCard : t().repeated(quantity)),
        ),
      );
      flip.dataset.rarity = rarity.id;

      flip.addEventListener("click", () => {
        if (flip.classList.contains("is-flipped")) return;
        flip.classList.add("is-flipped");
        if (rarity.holo) flip.classList.add("is-special");
        flipped++;
        if (flipped === opened.length) {
          hint.textContent = t().addedToInventory;
          summary.hidden = false;
          done.hidden = false;
        }
      });
      row.append(flip);
    });

    stage.replaceChildren(row, hint, summary, done);
    stage.classList.add("is-revealing");
  }

  document.body.append(overlay);
  requestAnimationFrame(() => overlay.classList.add("is-open"));
  pack.focus();
}
