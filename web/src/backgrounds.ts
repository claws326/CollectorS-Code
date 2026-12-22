import "./backgrounds.css";
import { el } from "./card";
import { getLang, t } from "./i18n";

// Fundos: "#rrggbb" (cor do seletor RGB), "preset:<id>" (fundo pronto) ou null (padrão).

export type BackgroundOption = { id: string; name: string; nameEn: string };

let presets: BackgroundOption[] = [];

/** Lista de fundos prontos (vem do servidor, em /api/catalog). */
export function setBackgroundPresets(list: BackgroundOption[]) {
  presets = list;
}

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

type PickerOptions = {
  title: string;
  value: string | null;
  /** Texto da opção "sem escolha" (ex.: "Foto do Discord", "Padrão"). */
  noneLabel: string;
  /** Salva a escolha; se lançar, a mensagem aparece na janela. */
  onPick: (value: string | null) => Promise<void>;
};

/** Janela para escolher um fundo: fundos prontos ou uma cor pelo seletor RGB. */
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

  const swatch = (value: string | null, label: string) => {
    const button = el(
      "button",
      { class: `picker__swatch ${options.value === value ? "is-active" : ""}`, type: "button", title: label, onclick: () => pick(value) },
      paintBackground(el("span", { class: "picker__preview" }), value),
      el("span", { class: "picker__label" }, label),
    );
    button.setAttribute("aria-pressed", String(options.value === value));
    return button;
  };

  // Seletor RGB: o nativo do navegador + campo hexadecimal.
  const initialColor = options.value?.startsWith("#") ? options.value : "#8b7bff";
  const colorInput = el("input", { type: "color", value: initialColor, class: "picker__color", ariaLabel: t().chooseColor });
  const hexInput = el("input", {
    type: "text",
    value: initialColor,
    maxLength: 7,
    class: "picker__hex",
    ariaLabel: t().hexColor,
    spellcheck: false,
  });
  const colorPreview = paintBackground(el("span", { class: "picker__preview picker__preview--big" }), initialColor);
  const syncColor = (value: string) => {
    if (!/^#[0-9a-fA-F]{6}$/.test(value)) return false;
    colorInput.value = value.toLowerCase();
    hexInput.value = value.toLowerCase();
    paintBackground(colorPreview, value.toLowerCase());
    return true;
  };
  colorInput.addEventListener("input", () => syncColor(colorInput.value));
  hexInput.addEventListener("input", () => {
    const value = hexInput.value.startsWith("#") ? hexInput.value : `#${hexInput.value}`;
    syncColor(value);
  });
  const useColor = el(
    "button",
    {
      class: "button button--primary",
      type: "button",
      onclick: () => {
        const value = hexInput.value.startsWith("#") ? hexInput.value : `#${hexInput.value}`;
        if (!syncColor(value)) {
          status.textContent = t().colorFormat;
          return;
        }
        void pick(value.toLowerCase());
      },
    },
    t().useColor,
  );

  const overlay = el(
    "div",
    { class: "overlay", role: "dialog", ariaModal: "true", ariaLabel: options.title },
    closeButton,
    el(
      "div",
      { class: "picker" },
      el("h2", {}, options.title),
      el("h3", {}, t().readyBackgrounds),
      el(
        "div",
        { class: "picker__grid" },
        swatch(null, options.noneLabel),
        ...presets.map((preset) => swatch(`preset:${preset.id}`, getLang() === "pt" ? preset.name : preset.nameEn)),
      ),
      el("h3", {}, t().customColor),
      el("div", { class: "picker__custom" }, colorPreview, colorInput, hexInput, useColor),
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
