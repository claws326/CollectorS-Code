import "./pecas.css";
import { avatarElement } from "./avatar";
import type { Album, Card, Look, Piece, PieceKind, PublicUser, TitleReward } from "./api";

/** Cor livre de destaque, do seletor RGB. */
export const isAccentColor = (value: string | null): value is string => Boolean(value && /^#[0-9a-f]{6}$/i.test(value));
import { el } from "./card";
import { pick, t } from "./i18n";

// Peças do perfil: forma da foto, cor de destaque, moldura, estampa e disposição do mostruário.
// A lista vem do servidor (src/services/pecas.ts); aqui e em pecas.css fica só o visual.

let list: Piece[] = [];
let testReward: TitleReward | null = null;

/** Lista de peças e título do primeiro teste (vêm do servidor, em /api/catalog). */
export function setPieces(pieces: Piece[], reward: TitleReward) {
  list = pieces;
  testReward = reward;
}

/** Títulos que existem: um por coleção e o do primeiro teste. */
export const titlesOf = (albums: Album[]): TitleReward[] => [...albums.map((album) => album.reward), ...(testReward ? [testReward] : [])];

/** Peça de quem participou do teste: não dá para conseguir depois, então não aparece bloqueada. */
export const isTestPiece = (piece: Piece) => Boolean(testReward && piece.reward === testReward.id);

/** "Nova estampa: Lascas", para o resumo do pacote e os avisos. */
export const pieceNews = (piece: Piece) => (piece.kind === "moldura" ? t().newFrame : t().newPattern)(pick(piece.name, piece.nameEn));

/** Peças liberadas pelas cartas que acabaram de chegar. */
export function newPieces(before: Card[], now: Card[]) {
  return list.filter((piece) => piece.cards && before.length < piece.cards && now.length >= piece.cards);
}

export const piecesOf = (kind: PieceKind) => list.filter((piece) => piece.kind === kind);

/** Cor de destaque: a da peça ou a cor livre. null = sem destaque. */
export const accentOf = (look: Pick<Look, "destaque">) =>
  isAccentColor(look.destaque) ? look.destaque : (piecesOf("destaque").find((piece) => piece.id === look.destaque)?.color ?? null);

/** Pinta o perfil com a cor de destaque escolhida (sem escolha, fica como sempre foi). */
export function applyAccent(node: HTMLElement, look: Look) {
  const color = accentOf(look);
  if (color) node.style.setProperty("--destaque", color);
  else node.style.removeProperty("--destaque");
  node.classList.toggle("has-destaque", Boolean(color));
  return node;
}

/** Põe a estampa por cima do fundo e sempre atrás das cartas. where: a do banner ("estampa") ou a do Display. */
export function applyPattern(node: HTMLElement, look: Look, where: "estampa" | "estampa-display" = "estampa") {
  const pattern = look[where];
  if (pattern) node.prepend(el("div", { class: `estampa estampa--${pattern}`, ariaHidden: "true" }));
  return node;
}

/** Contorno de cada forma, em volta de uma foto de 100 por 100 centrada no zero. */
const outlines: Record<string, string> = {
  circulo: "M0 -56A56 56 0 0 1 0 56A56 56 0 0 1 0 -56Z",
  quadrado: "M-34 -56H34A22 22 0 0 1 56 -34V34A22 22 0 0 1 34 56H-34A22 22 0 0 1 -56 34V-34A22 22 0 0 1 -34 -56Z",
  hexagono: "M0 -57L49.4 -28.5V28.5L0 57L-49.4 28.5V-28.5Z",
};

const color = "var(--destaque, var(--accent))";
let gradients = 0;

// Texto fixo do código, nunca da pessoa: por isso pode ir em innerHTML.
function frameMarkup(frame: string, outline: string) {
  const line = (attributes: string) => `<path d="${outline}" pathLength="120" fill="none" stroke="${color}" stroke-linejoin="round" ${attributes}/>`;
  const id = `moldura-${gradients++}`;
  switch (frame) {
    case "dupla":
      return line('stroke-width="8"') + `<path d="${outline}" fill="none" stroke="var(--bg)" stroke-width="3" stroke-linejoin="round"/>`;
    case "pontilhada":
      return line('stroke-width="6" stroke-linecap="round" stroke-dasharray="0 4"');
    case "tracejada":
      return line('stroke-width="5" stroke-dasharray="6 4"');
    case "degrade":
      return (
        `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="${color}"/><stop offset="1" stop-color="#101820"/></linearGradient></defs>` +
        `<path d="${outline}" fill="none" stroke="url(#${id})" stroke-width="7" stroke-linejoin="round"/>`
      );
    case "brilho":
      return line('stroke-width="4" class="moldura__brilho"');
    case "primeiro-teste":
      return (
        `<path d="${outline}" fill="none" stroke="#101820" stroke-width="10" stroke-linejoin="round"/>` +
        `<path d="${outline}" fill="none" stroke="#e7c66b" stroke-width="3" stroke-linejoin="round"/>` +
        `<path d="${outline}" pathLength="120" fill="none" stroke="#e7c66b" stroke-width="10" stroke-dasharray="2 13" stroke-dashoffset="1"/>`
      );
    default:
      return line('stroke-width="5"');
  }
}

/** Desenho da moldura, na forma da foto. Fica em volta dela, sem cobrir. */
export function frameElement(frame: string, shape: string | null) {
  const wrapper = el("span", { class: "moldura", ariaHidden: "true" });
  wrapper.innerHTML = `<svg viewBox="-64 -64 128 128">${frameMarkup(frame, outlines[shape ?? "circulo"] ?? outlines.circulo!)}</svg>`;
  return wrapper;
}

/**
 * Ícone de uma forma com a moldura escolhida (sem moldura, só o contorno). Usado nas opções de forma,
 * para mostrar como a moldura fica em cada uma.
 */
export function shapeIcon(shape: string, frame: string | null) {
  const outline = outlines[shape] ?? outlines.circulo!;
  const wrapper = el("span", { class: "forma-icone", ariaHidden: "true" });
  // Texto fixo do código, nunca da pessoa: por isso pode ir em innerHTML.
  wrapper.innerHTML =
    `<svg viewBox="-64 -64 128 128"><path d="${outline}" transform="scale(.82)" fill="var(--panel-3)"/>` +
    (frame ? frameMarkup(frame, outline) : `<path d="${outline}" fill="none" stroke="${color}" stroke-width="5" stroke-linejoin="round"/>`) +
    `</svg>`;
  return wrapper;
}

/** Foto do perfil com a forma e a moldura escolhidas. */
export function photoElement(user: Pick<PublicUser, "name" | "avatar">, avatar: string | null, look: Look) {
  return el(
    "span",
    { class: `foto foto--${look.forma ?? "circulo"}` },
    avatarElement(user, avatar, "profile__avatar"),
    look.moldura ? frameElement(look.moldura, look.forma) : null,
  );
}
