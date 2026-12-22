import { api, ApiError, type OpenedCard, type PackStatus, type Rarity } from "./api";
import { cardBackElement, cardElement, el, logoSvg } from "./card";
import { pick, t } from "./i18n";
import { activityGuildId } from "./session";

type OpenPackOptions = {
  raritiesById: Map<string, Rarity>;
  onOpened: (cards: OpenedCard[], pack: PackStatus) => void;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Tela de abertura: pacote treme → rasga → cartas viradas → toque para revelar. */
export function openPackOverlay({ raritiesById, onOpened }: OpenPackOptions) {
  const status = el("p", { class: "pack-stage__hint" }, t().tapToOpen);
  const pack = el(
    "button",
    { class: "pack", type: "button", ariaLabel: t().openPack },
    el("span", { class: "pack__foil" }),
    el("span", { class: "pack__brand" }, logoSvg(), el("strong", {}, "Sonaria"), el("small", {}, "Collector")),
    el("span", { class: "pack__tear" }),
  );
  const stage = el("div", { class: "pack-stage" }, pack, status);
  const closeButton = el("button", { class: "icon-button overlay__close", type: "button", ariaLabel: t().close }, "✕");
  const overlay = el("div", { class: "overlay overlay--pack", role: "dialog", ariaModal: "true" }, closeButton, stage);

  let busy = false;
  const close = () => {
    if (busy) return;
    overlay.classList.add("is-leaving");
    setTimeout(() => overlay.remove(), 220);
  };
  closeButton.addEventListener("click", close);

  pack.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    pack.classList.add("is-shaking");
    status.textContent = t().opening;

    let opened: OpenedCard[];
    try {
      const [result] = await Promise.all([
        api<{ cards: OpenedCard[]; pack: PackStatus }>("/api/pack", {
          method: "POST",
          body: JSON.stringify({ guildId: activityGuildId() }),
        }),
        wait(900),
      ]);
      opened = result.cards;
      onOpened(opened, result.pack);
    } catch (error) {
      busy = false;
      pack.classList.remove("is-shaking");
      status.textContent = error instanceof ApiError ? error.message : t().packError;
      status.classList.add("is-error");
      return;
    }

    pack.classList.remove("is-shaking");
    pack.classList.add("is-torn");
    await wait(650);

    revealCards(opened);
    busy = false;
  });

  function revealCards(opened: OpenedCard[]) {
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
          done.hidden = false;
        }
      });
      row.append(flip);
    });

    stage.replaceChildren(row, hint, done);
    stage.classList.add("is-revealing");
  }

  document.body.append(overlay);
  requestAnimationFrame(() => overlay.classList.add("is-open"));
  pack.focus();
}
