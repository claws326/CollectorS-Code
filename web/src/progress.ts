import { api, ApiError, type Card, type Progress, type Rarity, type Redeemed } from "./api";
import { cardElement, el } from "./card";
import { pick, t } from "./i18n";

// Barra das repetidas: cada carta repetida vale 1 ponto. Barra cheia, a pessoa pega a carta
// que escolheu entre as que faltam.

/** Barra de 0 até a meta. O que passa da meta fica para a próxima. */
export function progressBar(progress: Progress) {
  const shown = Math.min(progress.points, progress.goal);
  const bar = el("div", { class: "progress__bar", role: "progressbar", ariaLabel: t().barLabel }, el("span", { style: `width:${(shown / progress.goal) * 100}%` }));
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", String(progress.goal));
  bar.setAttribute("aria-valuenow", String(shown));
  return bar;
}

type PanelOptions = {
  progress: Progress;
  /** Cartas que ainda faltam, com o número delas no inventory. */
  missing: { card: Card; number: number }[];
  raritiesById: Map<string, Rarity>;
  onChange: (progress: Progress) => void;
  onRedeemed: (result: Redeemed) => void;
};

export function progressPanel(options: PanelOptions) {
  const { progress, missing, raritiesById } = options;
  const full = progress.points >= progress.goal;
  const target = missing.find((entry) => entry.card.id === progress.target);
  const shown = Math.min(progress.points, progress.goal);
  const extra = progress.points - progress.goal;
  const status = el("p", { class: "bar-panel__status", role: "status" });

  const choose = () => openTargetPicker(options);
  const redeem = el("button", { class: "button button--primary button--glow", type: "button" }, t().getCard);
  redeem.addEventListener("click", async () => {
    redeem.disabled = true;
    status.textContent = "";
    try {
      options.onRedeemed(await redeemTarget(progress));
    } catch (error) {
      redeem.disabled = false;
      status.textContent = error instanceof ApiError ? error.message : t().redeemError;
    }
  });

  const rarity = target ? raritiesById.get(target.card.rarity) : undefined;
  return el(
    "section",
    { class: `bar-panel ${full && target ? "is-ready" : ""}` },
    el(
      "div",
      { class: "bar-panel__text" },
      el("h2", {}, t().barTitle),
      el("strong", { class: "bar-panel__count" }, t().barCount(shown, progress.goal)),
    ),
    progressBar(progress),
    el("p", {}, missing.length ? t().barHint : t().barComplete, extra > 0 && missing.length ? ` ${t().barExtra(extra)}` : null),
    missing.length
      ? el(
          "div",
          { class: "bar-panel__target" },
          target && rarity
            ? el("span", {}, `🎯 ${t().target(target.card.name)} `, el("b", { style: `color:${rarity.color}` }, `${rarity.symbol} ${pick(rarity.name, rarity.nameEn)}`))
            : el("span", { class: "muted" }, t().noTarget),
          full && target ? redeem : null,
          el("button", { class: target ? "text-button" : "button", type: "button", onclick: choose }, target ? t().changeTarget : t().chooseTarget),
        )
      : null,
    status,
  );
}

export const cardLabel = (number: number) => `#${String(number).padStart(3, "0")}`;

export async function saveTarget(cardId: string) {
  return (await api<{ progress: Progress }>("/api/target", { method: "PUT", body: JSON.stringify({ cardId }) })).progress;
}

/** points: o que a tela mostra. O servidor recusa o segundo de dois cliques juntos. */
function redeemTarget(progress: Progress) {
  return api<Redeemed>("/api/target/redeem", { method: "POST", body: JSON.stringify({ cardId: progress.target, points: progress.points }) });
}

/**
 * Janela com as cartas que faltam. Aparecem o nome, o número e a raridade; a arte continua secreta.
 * invite: versão de depois do primeiro pacote, com a pergunta e o botão "Escolher depois".
 */
export function openTargetPicker({ missing, raritiesById, progress, onChange, invite = false }: Omit<PanelOptions, "onRedeemed"> & { invite?: boolean }) {
  const status = el("p", { class: "picker__status muted", role: "status" });
  const closeButton = el("button", { class: "icon-button overlay__close", type: "button", ariaLabel: t().close }, "✕");
  let busy = false;

  const cards = missing.map(({ card, number }) => {
    const rarity = raritiesById.get(card.rarity)!;
    const button = el(
      "button",
      { class: `picker__card ${card.id === progress.target ? "is-active" : ""}`, type: "button" },
      cardElement(card, { rarity, owned: false }),
      el("span", {}, card.name),
      el("small", { class: "muted" }, cardLabel(number)),
      el("span", { class: "picker__rarity", style: `color:${rarity.color}` }, `${rarity.symbol} ${pick(rarity.name, rarity.nameEn)}`),
      card.collection ? el("small", { class: "muted" }, card.collection) : null,
    );
    button.setAttribute("aria-pressed", String(card.id === progress.target));
    button.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      status.textContent = t().saving;
      try {
        const next = await saveTarget(card.id);
        close();
        onChange(next);
      } catch (error) {
        busy = false;
        status.textContent = error instanceof ApiError ? error.message : t().saveError;
      }
    });
    return button;
  });

  const overlay = el(
    "div",
    { class: "overlay", role: "dialog", ariaModal: "true", ariaLabel: invite ? t().inviteTitle : t().chooseTarget },
    closeButton,
    el(
      "div",
      { class: "picker picker--wide" },
      el("h2", {}, invite ? t().inviteTitle : t().chooseTarget),
      el("p", { class: "muted" }, invite ? t().inviteHint(progress.goal) : t().targetHint),
      el("div", { class: "picker__cards" }, ...cards),
      status,
      invite ? el("button", { class: "button", type: "button", onclick: () => close() }, t().chooseLater) : null,
    ),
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
  closeButton.focus();
}
