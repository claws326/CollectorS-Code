import { el } from "./card";
import { t } from "./i18n";

// Controle de cor livre (cor de destaque): roda de cores, brilho, código (#rrggbb) e índices (R, G, B).
// Os quatro andam juntos: mexer em um atualiza os outros. A roda é só CSS (conic-gradient), sem imagem.

type Rgb = [number, number, number];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const toHex = ([r, g, b]: Rgb) => `#${[r, g, b].map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")}`;

export function fromHex(hex: string): Rgb | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const value = Number.parseInt(match[1]!, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** "255, 255, 255", "255 255 255" ou "rgb(255,255,255)". */
export function fromIndices(text: string): Rgb | null {
  const parts = text.replace(/rgb|\(|\)/gi, "").split(/[\s,;]+/).filter(Boolean);
  if (parts.length !== 3 || parts.some((part) => !/^\d{1,3}$/.test(part))) return null;
  const rgb = parts.map(Number) as Rgb;
  return rgb.every((part) => part <= 255) ? rgb : null;
}

/** Matiz (0–360), saturação e brilho (0–1). */
function toHsv([r, g, b]: Rgb): [number, number, number] {
  const [rr, gg, bb] = [r / 255, g / 255, b / 255];
  const max = Math.max(rr, gg, bb);
  const delta = max - Math.min(rr, gg, bb);
  let hue = 0;
  if (delta) {
    if (max === rr) hue = ((gg - bb) / delta) % 6;
    else if (max === gg) hue = (bb - rr) / delta + 2;
    else hue = (rr - gg) / delta + 4;
  }
  return [(hue * 60 + 360) % 360, max ? delta / max : 0, max];
}

function fromHsv(hue: number, saturation: number, value: number): Rgb {
  const chroma = value * saturation;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = value - chroma;
  const [r, g, b] = hue < 60 ? [chroma, x, 0] : hue < 120 ? [x, chroma, 0] : hue < 180 ? [0, chroma, x] : hue < 240 ? [0, x, chroma] : hue < 300 ? [x, 0, chroma] : [chroma, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255].map(Math.round) as Rgb;
}

export type ColorControl = { node: HTMLElement; set: (hex: string | null) => void };

/** onChange recebe sempre "#rrggbb" (minúsculo). set: mostra uma cor sem avisar (ex.: tocou numa cor pronta). */
export function colorControl(initial: string | null, onChange: (hex: string) => void): ColorControl {
  let [hue, saturation, value] = toHsv(fromHex(initial ?? "") ?? [139, 123, 255]);

  const marker = el("span", { class: "cor__marcador" });
  const wheel = el("div", { class: "cor__roda", role: "slider", tabIndex: 0, ariaLabel: t().colorWheel }, marker);
  const brightness = el("input", { type: "range", min: "0", max: "100", class: "cor__brilho", ariaLabel: t().brightness });
  const swatch = el("span", { class: "cor__amostra", ariaHidden: "true" });
  const hexInput = el("input", { type: "text", class: "picker__hex", maxLength: 7, spellcheck: false, ariaLabel: t().hexColor });
  const rgbInput = el("input", { type: "text", class: "picker__hex cor__rgb", maxLength: 18, spellcheck: false, ariaLabel: t().rgbIndices, placeholder: "255, 255, 255" });
  const error = el("p", { class: "picker__status muted", role: "status" });

  /** Atualiza tudo, menos o campo em que a pessoa está digitando. */
  function paint(skip?: HTMLInputElement) {
    const rgb = fromHsv(hue, saturation, value);
    const hex = toHex(rgb);
    const angle = (hue * Math.PI) / 180;
    // A roda tem o vermelho em cima, girando no sentido do relógio (como o conic-gradient).
    marker.style.left = `${50 + Math.sin(angle) * saturation * 50}%`;
    marker.style.top = `${50 - Math.cos(angle) * saturation * 50}%`;
    wheel.style.setProperty("--brilho", String(1 - value));
    wheel.setAttribute("aria-valuetext", hex);
    swatch.style.background = hex;
    brightness.value = String(Math.round(value * 100));
    if (skip !== hexInput) hexInput.value = hex;
    if (skip !== rgbInput) rgbInput.value = rgb.join(", ");
    error.textContent = "";
    return hex;
  }
  const changed = (skip?: HTMLInputElement) => onChange(paint(skip));

  function pickAt(event: PointerEvent) {
    const box = wheel.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    hue = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
    saturation = clamp(Math.hypot(x, y) * 2, 0, 1);
    // Na roda, a cor aparece sempre clara: escolher nela com o brilho no zero não mudaria nada.
    if (value < 0.15) value = 1;
    changed();
  }
  wheel.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    wheel.setPointerCapture(event.pointerId);
    pickAt(event);
    const move = (next: PointerEvent) => pickAt(next);
    const up = () => {
      wheel.removeEventListener("pointermove", move);
      wheel.removeEventListener("pointerup", up);
      wheel.removeEventListener("pointercancel", up);
    };
    wheel.addEventListener("pointermove", move);
    wheel.addEventListener("pointerup", up);
    wheel.addEventListener("pointercancel", up);
  });
  // Teclado: setas para os lados mudam a cor, para cima e para baixo a intensidade.
  wheel.addEventListener("keydown", (event) => {
    const steps: Record<string, () => void> = {
      ArrowLeft: () => (hue = (hue + 350) % 360),
      ArrowRight: () => (hue = (hue + 10) % 360),
      ArrowUp: () => (saturation = clamp(saturation + 0.05, 0, 1)),
      ArrowDown: () => (saturation = clamp(saturation - 0.05, 0, 1)),
    };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    step();
    changed();
  });
  brightness.addEventListener("input", () => {
    value = Number(brightness.value) / 100;
    changed();
  });
  const typed = (input: HTMLInputElement, read: (text: string) => Rgb | null) => () => {
    const rgb = read(input.value);
    if (!rgb) {
      error.textContent = t().colorFormatRgb;
      return;
    }
    [hue, saturation, value] = toHsv(rgb);
    changed(input);
  };
  hexInput.addEventListener("input", typed(hexInput, (text) => fromHex(text.startsWith("#") ? text : `#${text}`)));
  rgbInput.addEventListener("input", typed(rgbInput, fromIndices));

  paint();
  return {
    node: el(
      "div",
      { class: "cor" },
      wheel,
      el(
        "div",
        { class: "cor__campos" },
        el("label", { class: "cor__linha" }, el("span", {}, t().brightness), brightness),
        el("div", { class: "cor__linha" }, swatch, el("label", {}, el("span", { class: "muted" }, t().hexCode), hexInput)),
        el("label", { class: "cor__linha" }, el("span", { class: "muted" }, t().rgbIndices), rgbInput),
        error,
      ),
    ),
    set(hex) {
      const rgb = fromHex(hex ?? "");
      if (!rgb) return;
      [hue, saturation, value] = toHsv(rgb);
      paint();
    },
  };
}
