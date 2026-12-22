import { api, ApiError, isUncertain, type Album, type OpenedCard, type PackResult, type Piece, type Rarity } from "./api";
import { cardBackElement, cardElement, el, logoSvg } from "./card";
import { pick, t } from "./i18n";
import { pieceNews } from "./pecas";
import { progressBar } from "./progress";
import { activityGuildId } from "./session";

type OpenPackOptions = {
  raritiesById: Map<string, Rarity>;
  albumsById: Map<string, Album>;
  /** Quantos pacotes a tela mostra (o servidor recusa o segundo de dois cliques juntos). */
  count: number;
  onOpened: (result: PackResult) => void;
  /** Peças de perfil liberadas pelo pacote que acabou de abrir. */
  unlocked: () => Piece[];
  /** Primeiro pacote da pessoa: ocupa a tela toda, com título. */
  first?: boolean;
  /** O pacote já tinha sido aberto em outra tela: hora de atualizar esta. */
  onStale: () => void;
  /** A resposta não chegou: pergunta ao servidor se o pacote foi gravado. null = também não respondeu. */
  wasSaved: () => Promise<boolean | null>;
  /** Chamado ao fechar; opened = false se a pessoa fechou sem abrir. */
  onClosed?: (opened: boolean) => void;
};

/** "Reduzir movimento" ligado no aparelho: nada treme nem espera. */
const isCalm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Tela de abertura: pacote treme → rasga → cartas viradas → toque para revelar. "Pular" vai direto às cartas abertas. */
export function openPackOverlay({ raritiesById, albumsById, count, onOpened, unlocked, onStale, wasSaved, first = false, onClosed }: OpenPackOptions) {
  const status = el("p", { class: "pack-stage__hint", role: "status" }, t().tapToOpen);
  const pack = el(
    "button",
    { class: "pack", type: "button", ariaLabel: t().openPack },
    el("span", { class: "pack__foil" }),
    el("span", { class: "pack__brand" }, logoSvg(), el("strong", {}, "CollectorS")),
    el("span", { class: "pack__tear" }),
  );
  const stage = el("div", { class: "pack-stage" }, first ? el("h1", { class: "pack-stage__title" }, t().firstPack) : null, pack, status);
  const closeButton = el("button", { class: "icon-button overlay__close", type: "button", ariaLabel: t().close }, "✕");
  const overlay = el("div", { class: `overlay overlay--pack ${first ? "overlay--first" : ""}`, role: "dialog", ariaModal: "true", ariaLabel: first ? t().firstPack : t().openPack }, closeButton, stage);

  let busy = false;
  let opened = false;
  // "Pular" encerra as esperas da animação. O pacote já foi pedido ao servidor: pular não muda o que sai.
  let skipped = false;
  let endWait = () => {};
  const wait = (ms: number) =>
    skipped || isCalm()
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, ms);
          endWait = () => {
            clearTimeout(timer);
            resolve();
          };
        });
  const skipButton = el("button", { class: "text-button", type: "button" }, t().skip);
  skipButton.addEventListener("click", () => {
    skipped = true;
    skipButton.remove();
    endWait();
  });
  const close = () => {
    if (busy) return;
    document.removeEventListener("keydown", onKey);
    onClosed?.(opened);
    overlay.classList.add("is-leaving");
    setTimeout(() => overlay.remove(), 220);
  };
  const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
  document.addEventListener("keydown", onKey);
  closeButton.addEventListener("click", close);

  pack.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    pack.classList.add("is-shaking");
    status.textContent = t().opening;
    if (!isCalm()) stage.append(skipButton);

    let result: PackResult;
    try {
      [result] = await Promise.all([
        api<PackResult>("/api/pack", {
          method: "POST",
          body: JSON.stringify({ guildId: activityGuildId(), expected: count }),
        }),
        wait(700),
      ]);
      opened = true;
      onOpened(result);
    } catch (error) {
      pack.classList.remove("is-shaking");
      skipButton.remove();
      status.classList.add("is-error");
      if (isUncertain(error)) {
        status.textContent = t().checking;
        await askIfSaved();
        return;
      }
      busy = false;
      if (error instanceof ApiError && error.status === 409) onStale();
      status.textContent = error instanceof ApiError ? error.message : t().genericError;
      return;
    }

    pack.classList.remove("is-shaking");
    pack.classList.add("is-torn");
    await wait(500);

    busy = false;
    revealCards(result.cards, result);
  });

  /** Só diz que o pacote abriu ou não depois de o servidor responder. */
  async function askIfSaved() {
    const saved = await wasSaved();
    busy = false;
    if (saved === false) {
      status.textContent = t().packNotOpened;
      return;
    }
    status.textContent = saved ? t().packWasOpened : t().redeemError;
    opened = Boolean(saved);
    if (saved) status.classList.remove("is-error");
    pack.remove();
    stage.append(
      el("button", { class: "button button--primary", type: "button", onclick: () => (saved ? close() : location.reload()) }, saved ? t().seeInInventory : t().refresh),
    );
  }

  /** Cartas novas, barra das repetidas, a coleção mais perto (ou completa) e, às vezes, uma estampa que liberou. */
  function summaryView({ summary, after }: PackResult) {
    const progress = after?.progress;
    const albumName = (id: string) => {
      const album = albumsById.get(id);
      return album ? pick(album.title, album.titleEn) : "";
    };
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
      ...unlocked().map((piece) => el("li", { class: "is-gold" }, pieceNews(piece))),
    );
  }

  function revealCards(opened: OpenedCard[], result: PackResult) {
    const summary = summaryView(result);
    const hint = el("p", { class: "pack-stage__hint", role: "status" }, t().tapEach);
    const row = el("div", { class: "reveal-row" });
    const done = el("button", { class: "button button--primary", type: "button", hidden: true }, t().seeInInventory);
    done.addEventListener("click", close);

    // Quanto mais rara, mais forte o brilho em volta quando a carta vira. Antes de virar, todas são iguais.
    const order = [...raritiesById.keys()];
    const flips: HTMLButtonElement[] = [];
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
        { class: "flip", type: "button", ariaLabel: t().reveal(index + 1), style: `--delay:${index * 90}ms;--rarity:${rarity.color};--power:${(order.indexOf(rarity.id) / Math.max(1, order.length - 1)).toFixed(2)}` },
        el("div", { class: "flip__body" }, back, front),
        el(
          "div",
          { class: "flip__caption" },
          el("strong", {}, card.name),
          el("span", {}, `${rarity.symbol} ${pick(rarity.name, rarity.nameEn)}`),
          el("span", { class: quantity === 1 ? "flip__tag flip__tag--new" : "flip__tag" }, quantity === 1 ? t().newCard : t().repeated(quantity)),
        ),
      );
      const description = t().flippedCard(card.name, pick(rarity.name, rarity.nameEn), quantity === 1 ? t().newCard : t().repeated(quantity));

      flip.addEventListener("click", () => {
        if (flip.classList.contains("is-flipped")) return;
        flip.classList.add("is-flipped");
        flip.setAttribute("aria-label", description);
        flipped++;
        // O leitor de tela diz qual carta saiu.
        spoken.append(el("p", {}, description));
        if (flipped < opened.length) return;
        hint.textContent = t().addedToInventory;
        summary.hidden = false;
        done.hidden = false;
        const hadFocus = document.activeElement === flipAll;
        flipAll.remove();
        if (hadFocus) done.focus({ preventScroll: true });
      });
      flips.push(flip);
      row.append(flip);
    });

    const spoken = el("div", { class: "sr-only", ariaLive: "polite" });
    const flipAll = el("button", { class: "button", type: "button" }, t().flipAll);
    let flippingAll = false;
    flipAll.addEventListener("click", () => {
      if (flippingAll) return;
      flippingAll = true;
      const closed = flips.filter((flip) => !flip.classList.contains("is-flipped"));
      closed.forEach((flip, index) => setTimeout(() => flip.click(), isCalm() || skipped ? 0 : index * 220));
    });

    stage.replaceChildren(row, hint, flipAll, summary, done, spoken);
    stage.classList.add("is-revealing");
    if (skipped) {
      flipAll.click();
      done.focus({ preventScroll: true });
    } else flips[0]?.focus({ preventScroll: true });
  }

  document.body.append(overlay);
  requestAnimationFrame(() => overlay.classList.add("is-open"));
  pack.focus({ preventScroll: true });
}
