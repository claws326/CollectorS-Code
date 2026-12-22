import { fetchMedia } from "./api";

// Imagens das cartas. Em vez de <img> com um link, a carta é desenhada num <canvas>: não há
// endereço para copiar nem "salvar imagem". Tudo fica só na memória da página.
// Isso dificulta copiar, mas não impede: quem vê a carta sempre pode tirar um print.

const bitmaps = new Map<string, Promise<ImageBitmap>>();
const masks = new Map<string, Promise<string>>();

function remember<T>(cache: Map<string, Promise<T>>, path: string, load: () => Promise<T>) {
  let task = cache.get(path);
  if (!task) {
    task = load();
    cache.set(path, task);
    // Falhou (rede, link vencido): tenta de novo na próxima vez.
    task.catch(() => cache.delete(path));
  }
  return task;
}

const observer = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      pending.get(entry.target)?.();
      pending.delete(entry.target);
    }
  },
  { rootMargin: "300px" },
);
const pending = new WeakMap<Element, () => void>();

/** Desenha a imagem no canvas quando ele estiver perto de aparecer na tela. */
export function paintArt(canvas: HTMLCanvasElement, path: string) {
  pending.set(canvas, () => {
    remember(bitmaps, path, async () => createImageBitmap(await fetchMedia(path)))
      .then((bitmap) => {
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
      })
      .catch((error) => console.error("Imagem da carta não carregou:", error));
  });
  observer.observe(canvas);
}

/** Máscara do holo. Enquanto não chega, o holo fica apagado (em vez de cobrir a carta toda). */
export function paintMask(root: HTMLElement, path: string) {
  root.style.setProperty("--mask", "linear-gradient(#000, #000)");
  remember(masks, path, async () => URL.createObjectURL(await fetchMedia(path)))
    .then((url) => root.style.setProperty("--mask", `url("${url}")`))
    .catch((error) => console.error("Máscara da carta não carregou:", error));
}

/** Esquece as imagens guardadas (os links novos têm outro endereço). */
export function clearMedia() {
  bitmaps.clear();
  masks.forEach((task) => void task.then(URL.revokeObjectURL, () => undefined));
  masks.clear();
}

/** Sem menu do botão direito (ou toque longo) nem arrastar em cima das cartas. */
export function protectCards() {
  const block = (event: Event) => {
    if (event.target instanceof Element && event.target.closest(".card, .tile, .flip, .album-slot, .showcase, .detail__card")) {
      event.preventDefault();
    }
  };
  document.addEventListener("contextmenu", block);
  document.addEventListener("dragstart", block);
}
