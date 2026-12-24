import "./clima.css";
import { resolveUrl, type Weather } from "./api";
import { el } from "./card";
import { t } from "./i18n";

// Clima do mostruário: prêmio de quem completa a coleção. Fica atrás da carta, nunca por cima da arte.
// Quem está vendo pode desligar (vale só no aparelho dele), e "reduzir movimento" do sistema deixa parado.

// Sem imagens no cards.json ("weather-pieces"), caem estes emojis.
const emojis: Record<Weather, string[]> = { doces: ["🍬", "🍭", "🍡", "🧁"] };
/** Mesma regra do servidor (catalog-schema.ts): só o nome do arquivo. */
const safeName = /^[A-Za-z0-9][A-Za-z0-9_-]*\.(png|webp|svg)$/i;
const offKey = "sonaria.weatherOff";

function isOff() {
  try {
    return localStorage.getItem(offKey) === "1";
  } catch {
    return false;
  }
}

/** Camada do clima. As posições são sempre as mesmas, para não pular a cada redesenho. */
export function weatherLayer(weather: Weather, images: string[] = [], count = 16) {
  const files = images.filter((name) => safeName.test(name));
  const piece = (index: number, size: number) => {
    if (!files.length) return { style: `--size:${size}px`, content: emojis[weather][index % emojis[weather].length]!, image: false };
    // A imagem cabe inteira num quadrado do tamanho da peça, sem esticar (background-size: contain).
    const url = resolveUrl(`/clima/${encodeURIComponent(files[index % files.length]!)}`);
    return { style: `--size:${size + 6}px;background-image:url("${url}")`, content: null, image: true };
  };
  return el(
    "div",
    { class: `clima clima--${weather}`, ariaHidden: "true" },
    ...Array.from({ length: count }, (_, index) => {
      const at = (index * 61.8) % 100;
      const seconds = 9 + ((index * 7) % 6);
      const { style, content, image } = piece(index, 16 + ((index * 5) % 14));
      return el(
        "span",
        {
          class: image ? "clima__imagem" : "",
          style: `left:${at.toFixed(1)}%;--still:${((index * 37) % 90) + 2}%;${style};animation-duration:${seconds}s;animation-delay:-${((index * 3.7) % seconds).toFixed(1)}s`,
        },
        content,
      );
    }),
  );
}

/** Liga o clima no mostruário e devolve o botão de ligar/desligar. */
export function attachWeather(stage: HTMLElement, weather: Weather, images: string[] = []) {
  const layer = weatherLayer(weather, images);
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
