// Fundos e estampas do perfil desenhados em SVG, para as imagens do banner e do Display no Discord.
// No site eles são CSS (web/src/backgrounds.css e web/src/pecas.css); aqui é uma cópia aproximada:
// as cores e a posição das luzes são as mesmas, mas o resultado não fica idêntico ao do site.
// Ao criar um fundo ou uma estampa, crie também aqui (sem isso, o Discord usa o fundo padrão ou fica sem estampa).
// Não usa banco nem artes: só desenha (testes/vitrine.test.ts).

type Stop = [offset: number, color: string];
/** Luz: uma elipse que vai da cor ao transparente. Posição e raios em fração da largura e da altura. */
type Glow = { x: number; y: number; rx: number; ry: number; color: string; alpha: number; fade?: number };
type Drawing = { angle: number; stops: Stop[]; glows?: Glow[] };

const drawings: Record<string, Drawing> = {
  aurora: {
    angle: 180,
    stops: [[0, "#081a26"], [0.55, "#0d2a3a"], [1, "#050b14"]],
    glows: [
      { x: 0.3, y: 0.15, rx: 0.6, ry: 0.45, color: "#4fd1c5", alpha: 0.75 },
      { x: 0.75, y: 0.3, rx: 0.55, ry: 0.4, color: "#8b7bff", alpha: 0.6 },
      { x: 0.5, y: 0.55, rx: 0.7, ry: 0.35, color: "#78ffaa", alpha: 0.3 },
    ],
  },
  nebulosa: {
    angle: 160,
    stops: [[0, "#140a35"], [1, "#070414"]],
    glows: [
      { x: 0.25, y: 0.3, rx: 0.5, ry: 0.4, color: "#7c3aff", alpha: 0.85 },
      { x: 0.72, y: 0.55, rx: 0.45, ry: 0.35, color: "#ff50c8", alpha: 0.65 },
      { x: 0.45, y: 0.9, rx: 0.55, ry: 0.35, color: "#46beff", alpha: 0.55 },
    ],
  },
  "por-do-sol": {
    angle: 180,
    stops: [[0, "#2b1055"], [0.35, "#7a2a8c"], [0.58, "#d53a9d"], [0.8, "#ff7a59"], [1, "#ffb36b"]],
    glows: [{ x: 0.5, y: 0.78, rx: 0.3, ry: 0.3, color: "#ffd678", alpha: 0.95, fade: 0.6 }],
  },
  oceano: {
    angle: 180,
    stops: [[0, "#1565c0"], [0.45, "#0d47a1"], [1, "#06203f"]],
    glows: [{ x: 0.5, y: 0, rx: 0.8, ry: 0.4, color: "#a0f0ff", alpha: 0.55 }],
  },
  floresta: {
    angle: 180,
    stops: [[0, "#2e7d32"], [0.45, "#1b5e20"], [1, "#0a2410"]],
    glows: [
      { x: 0.2, y: 0, rx: 0.3, ry: 0.5, color: "#dcffa0", alpha: 0.45 },
      { x: 0.65, y: 0, rx: 0.25, ry: 0.45, color: "#dcffa0", alpha: 0.35 },
    ],
  },
  brasa: {
    angle: 180,
    stops: [[0, "#1a0503"], [0.55, "#4a0f06"], [1, "#b33a0c"]],
    glows: [{ x: 0.5, y: 1.1, rx: 0.9, ry: 0.55, color: "#ffaa3c", alpha: 0.95 }],
  },
  sakura: {
    angle: 160,
    stops: [[0, "#ffd6e6"], [0.5, "#f48fb1"], [1, "#b05a7a"]],
    glows: [
      { x: 0.2, y: 0.15, rx: 0.45, ry: 0.35, color: "#ffe6f0", alpha: 0.8 },
      { x: 0.85, y: 0.35, rx: 0.4, ry: 0.3, color: "#ffaacd", alpha: 0.6 },
      { x: 0.4, y: 0.95, rx: 0.55, ry: 0.35, color: "#c85a8c", alpha: 0.55 },
    ],
  },
  dourado: {
    angle: 135,
    stops: [[0, "#3a2a05"], [0.3, "#8a6d0b"], [0.52, "#d4af37"], [0.6, "#f5d77a"], [0.85, "#8a6d0b"], [1, "#3a2a05"]],
  },
  "meia-noite": {
    angle: 180,
    stops: [[0, "#05051a"], [0.6, "#12164a"], [1, "#283593"]],
    glows: [
      { x: 0.8, y: 0.2, rx: 0.16, ry: 0.16, color: "#a0aaff", alpha: 0.25 },
      { x: 0.8, y: 0.2, rx: 0.05, ry: 0.05, color: "#e6ebff", alpha: 0.9, fade: 0.9 },
      { x: 0.3, y: 1, rx: 0.7, ry: 0.5, color: "#505adc", alpha: 0.45 },
    ],
  },
  cristal: { angle: 135, stops: [[0, "#e0f7fa"], [0.45, "#81d4fa"], [1, "#b39ddb"]] },
  doce: { angle: 135, stops: [[0, "#ffd1e8"], [0.5, "#ff9ecf"], [1, "#b388ff"]] },
  tempestade: {
    angle: 180,
    stops: [[0, "#37474f"], [0.6, "#1c2833"], [1, "#0d1418"]],
    glows: [
      { x: 0.3, y: 0.1, rx: 0.6, ry: 0.35, color: "#c8dceb", alpha: 0.35 },
      { x: 0.75, y: 0.25, rx: 0.5, ry: 0.3, color: "#8ca0b4", alpha: 0.35 },
    ],
  },
  "premio-lua-vermelha": {
    angle: 180,
    stops: [[0, "#12040a"], [0.65, "#3b0a16"], [1, "#5c1220"]],
    glows: [
      { x: 0.72, y: 0.3, rx: 0.3, ry: 0.3, color: "#c4212c", alpha: 0.6 },
      { x: 0.72, y: 0.3, rx: 0.09, ry: 0.09, color: "#ff8a6b", alpha: 1, fade: 0.95 },
      { x: 0.4, y: 1.05, rx: 0.9, ry: 0.4, color: "#78101e", alpha: 0.75 },
    ],
  },
  "premio-mare-alta": {
    angle: 180,
    stops: [[0, "#031b26"], [0.55, "#0b4a55"], [1, "#0f766e"]],
    glows: [
      { x: 0.5, y: 1.08, rx: 1.2, ry: 0.45, color: "#14b8a6", alpha: 1, fade: 0.75 },
      { x: 0.25, y: 0.74, rx: 0.6, ry: 0.16, color: "#befff0", alpha: 0.35 },
      { x: 0.8, y: 0.86, rx: 0.7, ry: 0.18, color: "#78e6dc", alpha: 0.4 },
    ],
  },
};

/** Estampas: o mesmo desenho do site (pecas.css), em branco, repetido. */
const patterns: Record<string, { width: number; height: number; body: string; transform?: string }> = {
  bolinhas: { width: 36, height: 36, body: `<circle cx="18" cy="18" r="5.5"/>` },
  listras: { width: 28, height: 28, body: `<rect width="8" height="28"/>`, transform: "rotate(45)" },
  ondas: { width: 60, height: 24, body: `<path d="M0 12Q15 0 30 12T60 12" fill="none" stroke="#fff" stroke-width="3"/>` },
  pegadas: {
    width: 80,
    height: 80,
    body: `<g id="p"><ellipse cx="20" cy="28" rx="8" ry="7"/><ellipse cx="9" cy="16" rx="3" ry="4.5" transform="rotate(-20 9 16)"/><ellipse cx="20" cy="12" rx="3" ry="5"/><ellipse cx="31" cy="16" rx="3" ry="4.5" transform="rotate(20 31 16)"/></g><use href="#p" x="40" y="40"/>`,
  },
  garras: {
    width: 96,
    height: 96,
    body: `<g id="g"><path d="M8 6Q14 24 8 44Q3 24 8 6Z"/><path d="M22 4Q29 26 22 50Q16 26 22 4Z"/><path d="M36 6Q42 24 36 44Q31 24 36 6Z"/></g><use href="#g" x="48" y="46"/>`,
  },
  estrelas: {
    width: 90,
    height: 90,
    body: `<path id="e" d="M22 6L26 18L38 22L26 26L22 38L18 26L6 22L18 18Z"/><use href="#e" x="44" y="46"/><circle cx="68" cy="20" r="2.5"/><circle cx="20" cy="66" r="2.5"/>`,
  },
  lascas: {
    width: 100,
    height: 100,
    body: `<path d="M10 12L30 4L24 30Z"/><path d="M58 16L88 30L66 40Z" opacity=".6"/><path d="M20 56L40 66L16 88Z" opacity=".7"/><path d="M62 66L84 60L78 92Z"/>`,
  },
};

const hexPattern = /^#[0-9a-f]{6}$/i;

/** Mistura duas cores #rrggbb (amount = quanto da segunda). */
export function mix(from: string, to: string, amount: number) {
  const parse = (hex: string) => [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));
  const [a, b] = [parse(from), parse(to)];
  return `#${a.map((value, index) => Math.round(value + (b[index]! - value) * amount).toString(16).padStart(2, "0")).join("")}`;
}

/** O que desenhar para um fundo: cor livre, fundo pronto ou o padrão (tema escuro do site). */
export function drawingOf(value: string | null): Drawing {
  if (value && hexPattern.test(value)) {
    const color = value.toLowerCase();
    return {
      angle: 160,
      stops: [[0, color], [1, mix(color, "#000000", 0.55)]],
      glows: [{ x: 0.25, y: 0, rx: 0.55, ry: 0.55, color: mix(color, "#ffffff", 0.3), alpha: 1, fade: 0.55 }],
    };
  }
  const preset = value?.startsWith("preset:") ? drawings[value.slice("preset:".length)] : undefined;
  return (
    preset ?? {
      angle: 160,
      stops: [[0, "#283848"], [0.7, "#101820"], [1, "#101820"]],
      glows: [
        { x: 0.2, y: 0, rx: 0.6, ry: 0.6, color: "#8b7bff", alpha: 0.35, fade: 0.6 },
        { x: 0.9, y: 0.3, rx: 0.55, ry: 0.55, color: "#6fd6ff", alpha: 0.22, fade: 0.55 },
      ],
    }
  );
}

/** Ângulo do CSS (0 = de baixo para cima, 180 = de cima para baixo) em pontas de um linearGradient. */
function gradientEnds(angle: number) {
  const radians = ((angle - 90) * Math.PI) / 180;
  const [dx, dy] = [Math.cos(radians) / 2, Math.sin(radians) / 2];
  const at = (value: number) => (value * 100).toFixed(2);
  return `x1="${at(0.5 - dx)}%" y1="${at(0.5 - dy)}%" x2="${at(0.5 + dx)}%" y2="${at(0.5 + dy)}%"`;
}

/**
 * SVG do fundo com a estampa por cima (opacidade 0,3, como no site), do tamanho pedido.
 * Só entram valores conhecidos (cores #rrggbb conferidas e desenhos fixos deste arquivo), nunca texto da pessoa.
 */
export function backgroundSvg(width: number, height: number, background: string | null, pattern: string | null, extra = "") {
  const drawing = drawingOf(background);
  const stops = drawing.stops.map(([offset, color]) => `<stop offset="${offset}" stop-color="${color}"/>`).join("");
  const glows = (drawing.glows ?? [])
    .map(
      (glow, index) =>
        `<radialGradient id="luz${index}"><stop offset="0" stop-color="${glow.color}" stop-opacity="${glow.alpha}"/><stop offset="${glow.fade ?? 0.7}" stop-color="${glow.color}" stop-opacity="0"/></radialGradient>`,
    )
    .join("");
  const ellipses = (drawing.glows ?? [])
    .map((glow, index) => `<ellipse cx="${glow.x * width}" cy="${glow.y * height}" rx="${glow.rx * width}" ry="${glow.ry * height}" fill="url(#luz${index})"/>`)
    .join("");
  const tile = pattern ? patterns[pattern] : undefined;
  const patternDef = tile
    ? `<pattern id="estampa" width="${tile.width}" height="${tile.height}" patternUnits="userSpaceOnUse"${tile.transform ? ` patternTransform="${tile.transform}"` : ""}><g fill="#fff">${tile.body}</g></pattern>`
    : "";
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
      `<defs><linearGradient id="fundo" ${gradientEnds(drawing.angle)}>${stops}</linearGradient>${glows}${patternDef}</defs>` +
      `<rect width="${width}" height="${height}" fill="url(#fundo)"/>${ellipses}` +
      (tile ? `<rect width="${width}" height="${height}" fill="url(#estampa)" opacity="0.3"/>` : "") +
      extra +
      `</svg>`,
  );
}

/** Lugares das cartas no Display, em pixels, para cada disposição (centro primeiro). */
export function displaySlots(layout: string | null, width: number, height: number) {
  const card = (w: number) => ({ w, h: Math.round(w * 1.4) });
  if (layout === "uma") {
    const { w, h } = card(240);
    return { cardId: { x: (width - w) / 2, y: (height - h) / 2, ...card(240) } };
  }
  if (layout === "lado") {
    const { w, h } = card(200);
    const gap = 24;
    const left = (width - 3 * w - 2 * gap) / 2;
    const top = (height - h) / 2;
    return {
      leftId: { x: left, y: top, w, h },
      cardId: { x: left + w + gap, y: top, w, h },
      rightId: { x: left + 2 * (w + gap), y: top, w, h },
    };
  }
  // Pódio (padrão): a do meio maior, as dos lados menores e um pouco mais baixas.
  const big = card(240);
  const small = card(180);
  const gap = 20;
  const top = (height - big.h) / 2;
  return {
    cardId: { x: (width - big.w) / 2, y: top, ...big },
    leftId: { x: (width - big.w) / 2 - gap - small.w, y: top + big.h - small.h, ...small },
    rightId: { x: (width + big.w) / 2 + gap, y: top + big.h - small.h, ...small },
  };
}
