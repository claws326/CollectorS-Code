import "./cena.css";
import type { Album, Card, Rarity } from "./api";
import { cardBackElement, cardElement, el } from "./card";
import { pick, t } from "./i18n";

// Cena de coleção completa: o nome, as cartas entrando uma a uma e o título ganho. Tudo cabe na faixa
// central da tela, sem nome de usuário. "Pular" vai direto ao fim, e o último quadro espera o toque.
// Com "reduzir movimento" ligado no aparelho, a cena começa no último quadro.

const maxCards = 6;
/** Quando cada parte começa, em ms. */
const cardsAt = 1000;
const togetherAt = 4000;

type SceneOptions = {
  /** Coleções completadas (mais de uma: uma cena só, com todos os nomes). */
  albums: Album[];
  cardsById: Map<string, Card>;
  raritiesById: Map<string, Rarity>;
  /** Próxima coleção incompleta. null = não falta nenhuma. */
  next: { album: Album; have: number } | null;
  onClose?: () => void;
  /** A pessoa pulou a cena antes do fim. */
  onSkip?: () => void;
};

export function openCompletionScene({ albums, cardsById, raritiesById, next, onClose, onSkip }: SceneOptions) {
  const name = (album: Album) => pick(album.title, album.titleEn);
  const ids = albums.flatMap((album) => album.cards);
  const shown = ids.slice(0, maxCards);

  const cards = shown.map((id, index) => {
    const card = cardsById.get(id);
    const rarity = card && raritiesById.get(card.rarity);
    // Sem a imagem, a carta aparece de costas e a cena segue.
    const view = card?.image && rarity ? cardElement(card, { rarity, owned: true }) : cardBackElement();
    const middle = (shown.length - 1) / 2;
    const delay = cardsAt + (index * (togetherAt - cardsAt - 600)) / shown.length;
    return el("div", { class: "scene__card", style: `--at:${index - middle};--delay:${Math.round(delay)}ms;z-index:${index + 1}` }, view);
  });
  // As que passam de 6 ficam juntas, atrás.
  if (ids.length > maxCards) cards.unshift(el("div", { class: "scene__card scene__card--rest", style: `--at:0;--delay:${cardsAt}ms` }, cardBackElement()));

  const action = el("button", { class: "text-button scene__skip", type: "button" }, t().skip);
  const overlay = el(
    "div",
    { class: "overlay scene", role: "dialog", ariaModal: "true", ariaLabel: `${t().collectionComplete}: ${albums.map(name).join(", ")}` },
    el(
      "div",
      { class: "scene__stage", style: `--count:${shown.length}` },
      el("h2", { class: "scene__name" }, albums.map(name).join(" · ")),
      el("div", { class: "scene__cards", ariaHidden: "true" }, ...cards),
      el(
        "div",
        { class: "scene__end" },
        el("strong", {}, t().collectionComplete),
        ...albums.map((album) => el("span", { class: "scene__title" }, `🏅 ${pick(album.reward.name, album.reward.nameEn)}`)),
        el("p", {}, next ? t().sceneNext(name(next.album), next.have, next.album.cards.length) : t().sceneAll),
      ),
    ),
    action,
  );

  let ended = false;
  let timer = 0;
  const finish = () => {
    if (ended) return;
    ended = true;
    window.clearTimeout(timer);
    overlay.classList.add("is-together", "is-ended");
    action.textContent = t().closeScene;
  };
  const close = () => {
    document.removeEventListener("keydown", onKey);
    window.clearTimeout(timer);
    overlay.classList.add("is-leaving");
    setTimeout(() => overlay.remove(), 220);
    onClose?.();
  };
  // Primeiro toque adianta para o fim; o seguinte fecha.
  const advance = () => {
    if (ended) return close();
    onSkip?.();
    finish();
  };
  const onKey = (event: KeyboardEvent) => event.key === "Escape" && advance();
  overlay.addEventListener("click", advance);
  document.addEventListener("keydown", onKey);

  document.body.append(overlay);
  requestAnimationFrame(() => overlay.classList.add("is-open"));
  action.focus();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) finish();
  else {
    timer = window.setTimeout(() => {
      overlay.classList.add("is-together");
      timer = window.setTimeout(finish, 1500);
    }, togetherAt);
  }
}
