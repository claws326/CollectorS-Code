// Teclado e leitor de tela com uma janela aberta (carta, pacote, busca…): o resto da página fica fora de alcance,
// e, ao fechar, o foco volta para onde a pessoa estava.

let lastOutside: HTMLElement | null = null;
let wasOpen = false;

const dialogs = () => [...document.querySelectorAll<HTMLElement>("body > .overlay:not(.is-leaving)")];

/** O botão de antes pode ter sido desenhado de novo: procura um igual pelo nome. */
function sameElement(before: HTMLElement) {
  if (before.isConnected) return before;
  const name = before.getAttribute("aria-label") ?? before.textContent;
  return [...document.querySelectorAll<HTMLElement>(`#app ${before.tagName}`)].find(
    (node) => (node.getAttribute("aria-label") ?? node.textContent) === name,
  );
}

function update() {
  const open = dialogs();
  const top = open.at(-1);
  for (const node of document.querySelectorAll<HTMLElement>("#app, .corner-tools, body > .overlay")) node.inert = Boolean(top) && node !== top;
  if (wasOpen && !top) {
    const lost = !document.activeElement || document.activeElement === document.body || document.activeElement.closest(".overlay");
    if (lost && lastOutside) sameElement(lastOutside)?.focus({ preventScroll: true });
  }
  wasOpen = Boolean(top);
}

export function watchDialogs() {
  document.addEventListener("focusin", ({ target }) => {
    if (target instanceof HTMLElement && !target.closest(".overlay, .corner-tools")) lastOutside = target;
  });
  const closing = new MutationObserver(update);
  new MutationObserver((changes) => {
    for (const { addedNodes } of changes) {
      for (const node of addedNodes) {
        if (node instanceof HTMLElement && node.classList.contains("overlay")) closing.observe(node, { attributes: true, attributeFilter: ["class"] });
      }
    }
    update();
  }).observe(document.body, { childList: true });
}
