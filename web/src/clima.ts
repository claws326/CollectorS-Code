import "./clima.css";
import type { Weather } from "./api";
import { el } from "./card";
import { t } from "./i18n";

// Clima do mostruário: prêmio de quem completa a coleção. Fica atrás da carta, nunca por cima da arte.
// Quem está vendo pode desligar (vale só no aparelho dele), e "reduzir movimento" do sistema deixa parado.

const pieces: Record<Weather, string[]> = { doces: ["🍬", "🍭", "🍡", "🧁"] };
const offKey = "sonaria.weatherOff";

function isOff() {
  try {
    return localStorage.getItem(offKey) === "1";
  } catch {
    return false;
  }
}

/** Camada do clima. As posições são sempre as mesmas, para não pular a cada redesenho. */
export function weatherLayer(weather: Weather, count = 16) {
  const set = pieces[weather];
  return el(
    "div",
    { class: `clima clima--${weather}`, ariaHidden: "true" },
    ...Array.from({ length: count }, (_, index) => {
      const at = (index * 61.8) % 100;
      const seconds = 9 + ((index * 7) % 6);
      return el(
        "span",
        { style: `left:${at.toFixed(1)}%;--still:${((index * 37) % 90) + 2}%;--size:${16 + ((index * 5) % 14)}px;animation-duration:${seconds}s;animation-delay:-${((index * 3.7) % seconds).toFixed(1)}s` },
        set[index % set.length]!,
      );
    }),
  );
}

/** Liga o clima no mostruário e devolve o botão de ligar/desligar. */
export function attachWeather(stage: HTMLElement, weather: Weather) {
  const layer = weatherLayer(weather);
  stage.prepend(layer);
  const button = el("button", { class: "showcase__weather", type: "button" });
  const paint = () => {
    const off = isOff();
    layer.hidden = off;
    button.textContent = off ? t().weatherOn : t().weatherOff;
    button.setAttribute("aria-pressed", String(!off));
  };
  button.addEventListener("click", () => {
    try {
      localStorage.setItem(offKey, isOff() ? "0" : "1");
    } catch {
      // Sem armazenamento: continua como está.
    }
    paint();
  });
  paint();
  stage.append(button);
}
