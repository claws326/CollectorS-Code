import "./backgrounds.css";
import { el } from "./card";
import { getLang, t } from "./i18n";

// Fundos: "#rrggbb" (cor do seletor RGB), "preset:<id>" (fundo pronto) ou null (padrão).

import type { BackgroundOption } from "./api";

let presets: BackgroundOption[] = [];

/** Lista de fundos prontos (vem do servidor, em /api/catalog). */
export function setBackgroundPresets(list: BackgroundOption[]) {
  presets = list;
}

/** Prêmios da pessoa: os fundos de prêmio só aparecem na escolha para quem ganhou. */
let earned: string[] = [];
export function setEarnedItems(rewards: string[]) {
  earned = rewards;
}

/** Fundos prontos que a pessoa pode usar. */
export const usableBackgrounds = () => presets.filter((preset) => !preset.item || earned.includes(preset.item)).map((preset) => `preset:${preset.id}`);

/** Pinta um elemento com o fundo escolhido (remove o anterior). */
export function paintBackground(node: HTMLElement, value: string | null) {
  [...node.classList].filter((name) => name.startsWith("bg--")).forEach((name) => node.classList.remove(name));
  node.classList.add("bg");
  node.style.removeProperty("--bg-color");
  if (value?.startsWith("#")) {
    node.classList.add("bg--cor");
    node.style.setProperty("--bg-color", value);
  } else if (value?.startsWith("preset:")) {
    node.classList.add(`bg--${value.slice("preset:".length)}`);
  } else {
    node.classList.add("bg--padrao");
  }
  return node;
}

type ChoiceOptions = {
  value: string | null;
  /** Texto da opção "sem escolha" (ex.: "Foto do Discord", "Padrão"). */
  noneLabel: string;
  onPick: (value: string | null) => void;
};

/** As opções de fundo: prontos ou uma cor pelo seletor RGB. live = a cor vale enquanto a pessoa mexe. */
export function backgroundChoices(options: ChoiceOptions & { live?: boolean }) {
  const swatches: HTMLButtonElement[] = [];
  const mark = (value: string | null) =>
    swatches.forEach((button) => {
      const active = (button.dataset.value || null) === value;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  const choose = (value: string | null) => {
    if (options.live) mark(value);
    options.onPick(value);
  };
  const swatch = (value: string | null, label: string) => {
    const button = el(
      "button",
      { class: "picker__swatch", type: "button", title: label, onclick: () => choose(value) },
      paintBackground(el("span", { class: "picker__preview" }), value),
      el("span", { class: "picker__label" }, label),
    );
    button.dataset.value = value ?? "";
    swatches.push(button);
    return button;
  };

  // Seletor RGB: o nativo do navegador + campo hexadecimal.
  const initialColor = options.value?.startsWith("#") ? options.value : "#8b7bff";
  const colorInput = el("input", { type: "color", value: initialColor, class: "picker__color", ariaLabel: t().chooseColor });
  const hexInput = el("input", { type: "text", value: initialColor, maxLength: 7, class: "picker__hex", ariaLabel: t().hexColor, spellcheck: false });
  const colorPreview = paintBackground(el("span", { class: "picker__preview picker__preview--big" }), initialColor);
  const colorError = el("p", { class: "picker__status muted", role: "status" });
  const typed = () => (hexInput.value.startsWith("#") ? hexInput.value : `#${hexInput.value}`).toLowerCase();
  const syncColor = (value: string) => {
    if (!/^#[0-9a-f]{6}$/.test(value)) return false;
    colorInput.value = value;
    if (typed() !== value) hexInput.value = value;
    paintBackground(colorPreview, value);
    colorError.textContent = "";
    if (options.live) choose(value);
    return true;
  };
  colorInput.addEventListener("input", () => syncColor(colorInput.value.toLowerCase()));
  hexInput.addEventListener("input", () => syncColor(typed()));
  const useColor = el(
    "button",
    {
      class: "button button--primary",
      type: "button",
      onclick: () => {
        if (syncColor(typed())) choose(typed());
        else colorError.textContent = t().colorFormat;
      },
    },
    t().useColor,
  );

  const grid = el(
    "div",
    { class: "picker__grid" },
    swatch(null, options.noneLabel),
    ...presets
      .filter((preset) => !preset.item || earned.includes(preset.item))
      .map((preset) => swatch(`preset:${preset.id}`, getLang() === "pt" ? preset.name : preset.nameEn)),
  );
  mark(options.value);
  return [
    el("h3", {}, t().readyBackgrounds),
    grid,
    el("h3", {}, t().customColor),
    el("div", { class: "picker__custom" }, colorPreview, colorInput, hexInput, useColor),
    colorError,
  ];
}

type PickerOptions = Omit<ChoiceOptions, "onPick"> & {
  title: string;
  /** Salva a escolha; se lançar, a mensagem aparece na janela. */
  onPick: (value: string | null) => Promise<void>;
};

/** Janela para escolher um fundo (usada nos álbuns). */
export function openBackgroundPicker(options: PickerOptions) {
  const status = el("p", { class: "picker__status muted", role: "status" });
  const closeButton = el("button", { class: "icon-button overlay__close", type: "button", ariaLabel: t().close }, "✕");

  let busy = false;
  const pick = async (value: string | null) => {
    if (busy) return;
    busy = true;
    status.textContent = t().saving;
    try {
      await options.onPick(value);
      close();
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : t().saveError;
    } finally {
      busy = false;
    }
  };

  const overlay = el(
    "div",
    { class: "overlay", role: "dialog", ariaModal: "true", ariaLabel: options.title },
    closeButton,
    el(
      "div",
      { class: "picker" },
      el("h2", {}, options.title),
      ...backgroundChoices({ value: options.value, noneLabel: options.noneLabel, onPick: (value) => void pick(value) }),
      status,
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
