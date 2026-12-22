import type { Card, Rarity } from "./api";
import { t } from "./i18n";
import { animateWhenVisible, paintArt, paintMask } from "./media";

type ElementProps<K extends keyof HTMLElementTagNameMap> = {
  [P in Exclude<keyof HTMLElementTagNameMap[K], "style">]?: HTMLElementTagNameMap[K][P];
} & { class?: string; style?: string };

/** Cor da raridade para textos: puxada para a cor do texto do tema, para dar leitura no claro e no escuro. */
export const rarityText = (color: string) => `color:color-mix(in srgb, ${color} 60%, var(--text))`;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: ElementProps<K> = {} as ElementProps<K>,
  ...children: (Node | string | null | undefined | false)[]
) {
  const node = document.createElement(tag);
  const { class: className, style, ...rest } = props;
  if (className) node.className = className;
  if (style) node.setAttribute("style", style);
  Object.assign(node, rest);
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child);
  }
  return node;
}

type CardOptions = {
  rarity: Rarity;
  owned: boolean;
  /** Inclinação 3D e brilho seguindo o ponteiro. */
  interactive?: boolean;
  size?: "thumb" | "large";
  /** Usa a imagem maior sem mudar o tamanho na tela (álbum, onde a carta pode ser ampliada). */
  sharp?: boolean;
};

/** Monta a carta em camadas: arte, efeitos holo (com máscara), reflexo. */
export function cardElement(card: Card, options: CardOptions) {
  const { rarity, owned, interactive = false, size = "thumb", sharp = false } = options;
  const holo = owned && card.holo;

  const root = el("div", {
    class: [
      "card",
      `card--${size}`,
      owned ? "is-owned" : "is-missing",
      holo ? "is-holo" : "",
      holo && !card.mask ? "no-mask" : "",
      holo && card.holoPulse ? "holo-mod--pulso" : "",
      interactive ? "is-interactive" : "",
    ].join(" "),
    style: [
      `--rarity:${rarity.color}`,
      holo ? `--holo-strength:${card.holoStrength}` : "",
    ]
      .filter(Boolean)
      .join(";"),
  });
  root.dataset.rarity = rarity.id;

  // Carta não obtida: o servidor não manda a imagem, então aparece só o "?".
  const source = size === "large" || sharp ? card.image : card.thumb;
  const image = source ? el("canvas", { class: "card__art", role: "img", ariaLabel: owned ? card.name : t().notObtained }) : null;
  if (image && source) paintArt(image, source);
  if (holo && card.mask) paintMask(root, card.mask);
  if (holo) animateWhenVisible(root);

  const inner = el(
    "div",
    { class: "card__inner" },
    image,
    // Uma camada por efeito do holo-type, na ordem: o visual de cada uma fica em holo.css.
    ...(holo ? card.holoEffects.map((effect) => el("div", { class: `holo holo--${effect}` })) : []),
    el("div", { class: "card__glare" }),
    owned ? null : el("div", { class: "card__unknown" }, el("span", {}, "?")),
  );

  root.append(inner);
  if (interactive) attachTilt(root);
  return root;
}

export function cardBackElement() {
  return el(
    "div",
    { class: "card card--back" },
    el(
      "div",
      { class: "card__inner" },
      el("div", { class: "card-back" }, el("div", { class: "card-back__emblem" }, logoSvg())),
    ),
  );
}

/** Atualiza as variáveis CSS que movem a inclinação, o holo e o reflexo. */
function setPointer(root: HTMLElement, x: number, y: number, active: boolean) {
  const clampedX = Math.min(1, Math.max(0, x));
  const clampedY = Math.min(1, Math.max(0, y));
  root.style.setProperty("--px", `${(clampedX * 100).toFixed(2)}%`);
  root.style.setProperty("--py", `${(clampedY * 100).toFixed(2)}%`);
  root.style.setProperty("--rx", `${((0.5 - clampedY) * 22).toFixed(2)}deg`);
  root.style.setProperty("--ry", `${((clampedX - 0.5) * 26).toFixed(2)}deg`);
  root.style.setProperty(
    "--hyp",
    Math.min(1, Math.hypot(clampedX - 0.5, clampedY - 0.5) * 2).toFixed(3),
  );
  root.classList.toggle("is-active", active);
}

export function attachTilt(root: HTMLElement) {
  let frame = 0;

  const onMove = (event: PointerEvent) => {
    const rect = root.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => setPointer(root, x, y, true));
  };

  const onLeave = () => {
    cancelAnimationFrame(frame);
    setPointer(root, 0.5, 0.5, false);
  };

  root.addEventListener("pointermove", onMove);
  root.addEventListener("pointerdown", onMove);
  root.addEventListener("pointerleave", onLeave);
  root.addEventListener("pointercancel", onLeave);
  setPointer(root, 0.5, 0.5, false);
}

/** No celular, inclinar o aparelho move o holo da carta em destaque. */
export function attachGyro(root: HTMLElement) {
  const onOrientation = (event: DeviceOrientationEvent) => {
    if (event.beta === null || event.gamma === null) return;
    const x = 0.5 + Math.max(-30, Math.min(30, event.gamma)) / 60;
    const y = 0.5 + Math.max(-30, Math.min(30, event.beta - 40)) / 60;
    setPointer(root, x, y, true);
  };
  window.addEventListener("deviceorientation", onOrientation);
  return () => window.removeEventListener("deviceorientation", onOrientation);
}

export function logoSvg() {
  const wrapper = document.createElement("span");
  wrapper.className = "logo";
  wrapper.innerHTML = `<svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd27a"/><stop offset=".5" stop-color="#b9a6ff"/><stop offset="1" stop-color="#6fd6ff"/></linearGradient></defs><path d="M32 4 L40 24 L60 32 L40 40 L32 60 L24 40 L4 32 L24 24 Z" fill="url(#lg)"/><circle cx="32" cy="32" r="7" fill="#0d0c1d"/><circle cx="32" cy="32" r="3.2" fill="url(#lg)"/></svg>`;
  return wrapper;
}
