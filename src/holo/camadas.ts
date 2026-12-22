// Peças usadas para montar os efeitos holográficos do GIF do Discord.
//
// Cada efeito em efeitos.ts é uma lista destas camadas, aplicadas em ordem sobre a
// arte, pixel a pixel. Todas respeitam a máscara: `p.s` é a força do holo naquele
// pixel (0 = preto na máscara, 1 = branco), já multiplicada pelos modificadores.
//
// Cores: "#rrggbb" ou "raridade" (usa a cor da raridade da carta).
// Modos de mistura: "mistura" (pinta por cima), "tela" (só clareia) e "multiplicar" (só escurece).

export type RGB = readonly [number, number, number];
export type Color = string;
export type BlendMode = "mistura" | "tela" | "multiplicar";

/** Pixel sendo pintado. As camadas alteram r, g e b. */
export type Pixel = {
  /** Posição em pixels. */
  x: number;
  y: number;
  /** Posição de 0 a 1 (u = horizontal, v = vertical). */
  u: number;
  v: number;
  /** Índice do pixel (y * largura + x). */
  i: number;
  /** Força do holo neste pixel (máscara × modificadores). */
  s: number;
  r: number;
  g: number;
  b: number;
};

export type RenderEnv = {
  width: number;
  height: number;
  /** Arte original em RGB (3 bytes por pixel). */
  base: Uint8Array;
  /** Números aleatórios fixos por carta: o mesmo ID sempre gera o mesmo efeito. */
  random: () => number;
  /** Direção diagonal das faixas (radianos), sorteada por carta. */
  angle: number;
  rarityColor: RGB;
};

export type LayerInstance = {
  /** Chamado uma vez por quadro, antes dos pixels (t vai de 0 a 1 ao longo do GIF). */
  frame?: (t: number) => void;
  pixel: (p: Pixel, t: number) => void;
};

/** Uma camada recebe os dados da carta e devolve a função que pinta cada pixel. */
export type Layer = (env: RenderEnv) => LayerInstance;

// ---------------------------------------------------------------- utilidades

const TAU = Math.PI * 2;
const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

export function parseHex(hex: string): RGB {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function colorOf(env: RenderEnv, color: Color): RGB {
  return color === "raridade" ? env.rarityColor : parseHex(color);
}

/** Gerador pseudoaleatório pequeno e determinístico. */
export function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function hsv(hue: number, saturation: number, value = 1): RGB {
  const h = (((hue % 1) + 1) % 1) * 6;
  const sector = Math.floor(h);
  const fraction = h - sector;
  const p = value * (1 - saturation);
  const q = value * (1 - saturation * fraction);
  const t = value * (1 - saturation * (1 - fraction));
  const [r, g, b] = [
    [value, t, p],
    [q, value, p],
    [p, value, t],
    [p, q, value],
    [t, p, value],
    [value, p, q],
  ][sector % 6]!;
  return [r! * 255, g! * 255, b! * 255];
}

/** Tabela com 720 tons do arco-íris (3 bytes cada). */
function hueTable(saturation: number) {
  const table = new Float32Array(720 * 3);
  for (let index = 0; index < 720; index++) table.set(hsv(index / 720, saturation), index * 3);
  return table;
}

/** Degradê com 256 passos entre as cores dadas (igualmente espaçadas). */
function rampTable(colors: RGB[]) {
  const table = new Float32Array(256 * 3);
  for (let index = 0; index < 256; index++) {
    const position = (index / 255) * (colors.length - 1);
    const from = Math.min(colors.length - 2, Math.floor(position));
    const fraction = colors.length === 1 ? 0 : position - from;
    const a = colors[Math.max(0, from)]!;
    const b = colors[Math.min(colors.length - 1, from + 1)]!;
    for (let channel = 0; channel < 3; channel++) {
      table[index * 3 + channel] = a[channel]! + (b[channel]! - a[channel]!) * fraction;
    }
  }
  return table;
}

function blendInto(p: Pixel, r: number, g: number, b: number, amount: number, mode: BlendMode) {
  const a = amount > 1 ? 1 : amount;
  if (a <= 0) return;
  if (mode === "tela") {
    p.r += (r * (255 - p.r)) / 255 * a;
    p.g += (g * (255 - p.g)) / 255 * a;
    p.b += (b * (255 - p.b)) / 255 * a;
  } else if (mode === "multiplicar") {
    p.r += ((p.r * r) / 255 - p.r) * a;
    p.g += ((p.g * g) / 255 - p.g) * a;
    p.b += ((p.b * b) / 255 - p.b) * a;
  } else {
    p.r += (r - p.r) * a;
    p.g += (g - p.g) * a;
    p.b += (b - p.b) * a;
  }
}

const luminance = (p: Pixel) => (p.r * 0.299 + p.g * 0.587 + p.b * 0.114) / 255;

function diagonal(env: RenderEnv) {
  const dx = Math.cos(env.angle);
  const dy = Math.sin(env.angle);
  return { dx, dy, span: env.width * dx + env.height * dy };
}

/** Ruído suave (value noise em 3 oitavas), normalizado de 0 a 1. `cells` = células na largura. */
function noiseMap(width: number, height: number, cells: number, random: () => number, octaves = 3) {
  const map = new Float32Array(width * height);
  let amplitude = 1;
  for (let octave = 0; octave < octaves; octave++) {
    const cellSize = Math.max(2, width / (cells * 2 ** octave));
    const gridWidth = Math.ceil(width / cellSize) + 2;
    const gridHeight = Math.ceil(height / cellSize) + 2;
    const grid = new Float32Array(gridWidth * gridHeight).map(() => random());
    for (let y = 0; y < height; y++) {
      const gy = y / cellSize;
      const y0 = Math.floor(gy);
      const fy = gy - y0;
      const sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < width; x++) {
        const gx = x / cellSize;
        const x0 = Math.floor(gx);
        const fx = gx - x0;
        const sx = fx * fx * (3 - 2 * fx);
        const top = grid[y0 * gridWidth + x0]! + (grid[y0 * gridWidth + x0 + 1]! - grid[y0 * gridWidth + x0]!) * sx;
        const bottom =
          grid[(y0 + 1) * gridWidth + x0]! +
          (grid[(y0 + 1) * gridWidth + x0 + 1]! - grid[(y0 + 1) * gridWidth + x0]!) * sx;
        map[y * width + x]! += (top + (bottom - top) * sy) * amplitude;
      }
    }
    amplitude *= 0.5;
  }
  let min = Infinity;
  let max = -Infinity;
  for (const value of map) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const range = max - min || 1;
  for (let index = 0; index < map.length; index++) map[index] = (map[index]! - min) / range;
  return map;
}

/** Mapa de ruído um pouco maior que a carta, para "andar" em círculo ao longo do GIF. */
function driftingNoise(env: RenderEnv, cells: number, movement: number) {
  const radius = Math.round(movement * env.width);
  const mapWidth = env.width + radius * 2 + 1;
  const mapHeight = env.height + radius * 2 + 1;
  const map = noiseMap(mapWidth, mapHeight, cells * (mapWidth / env.width), env.random);
  let offset = 0;
  return {
    frame(t: number) {
      const ox = radius + Math.round(radius * Math.cos(TAU * t));
      const oy = radius + Math.round(radius * Math.sin(TAU * t));
      offset = oy * mapWidth + ox;
    },
    at(p: Pixel) {
      return map[offset + p.y * mapWidth + p.x]!;
    },
  };
}

function stampMax(buffer: Float32Array, width: number, height: number, x: number, y: number, value: number) {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const index = y * width + x;
  if (value > buffer[index]!) buffer[index] = value;
}

// ---------------------------------------------------------------- camadas

/** Arco-íris em faixas diagonais que deslizam ao longo do GIF. */
export function arcoIris({ forca = 0.38, saturacao = 0.7, repeticoes = 1.6 } = {}): Layer {
  return (env) => {
    const table = hueTable(saturacao);
    const hueOffset = env.random();
    const { dx, dy, span } = diagonal(env);
    return {
      pixel(p, t) {
        let hue = ((p.x * dx + p.y * dy) / span) * repeticoes + hueOffset + t;
        hue -= Math.floor(hue);
        const k = Math.floor(hue * 720) * 3;
        blendInto(p, table[k]!, table[k + 1]!, table[k + 2]!, forca * p.s, "mistura");
      },
    };
  };
}

/** Faixa de luz diagonal que atravessa a carta. `passadas` = quantas vezes por ciclo. */
export function faixaDeBrilho({ cor = "#ffffff", largura = 0.07, forca = 0.7, passadas = 1 } = {}): Layer {
  return (env) => {
    const [r, g, b] = colorOf(env, cor);
    const { dx, dy, span } = diagonal(env);
    const spread = 2 * largura * largura;
    let center = 0;
    return {
      frame(t) {
        center = -0.25 + 1.5 * ((t * passadas) % 1);
      },
      pixel(p) {
        const distance = (p.x * dx + p.y * dy) / span - center;
        const shine = Math.exp(-(distance * distance) / spread);
        if (shine > 0.01) blendInto(p, r, g, b, shine * forca * p.s, "mistura");
      },
    };
  };
}

/** Leque de cores girando em volta de um ponto, como o verso de um CD. */
export function prisma({ forca = 0.45, saturacao = 0.6, bracos = 2, aneis = 0.25 } = {}): Layer {
  return (env) => {
    const table = hueTable(saturacao);
    const hueOffset = env.random();
    let cx = 0;
    let cy = 0;
    return {
      frame(t) {
        cx = env.width * (0.5 + 0.16 * Math.cos(TAU * t));
        cy = env.height * (0.42 + 0.1 * Math.sin(TAU * t));
      },
      pixel(p, t) {
        const ax = p.x - cx;
        const ay = p.y - cy;
        let hue = (Math.atan2(ay, ax) / TAU) * bracos + hueOffset + t;
        hue -= Math.floor(hue);
        const k = Math.floor(hue * 720) * 3;
        const distance = Math.sqrt(ax * ax + ay * ay) / env.width;
        const ring = 1 - aneis + aneis * (0.5 + 0.5 * Math.sin(distance * TAU * 12 - TAU * t * 2));
        blendInto(p, table[k]!, table[k + 1]!, table[k + 2]!, forca * ring * p.s, "mistura");
      },
    };
  };
}

/**
 * Pontinhos que piscam em momentos diferentes.
 * formato: "ponto", "cruz" ou "estrela". `piscadas` = quantas vezes cada um pisca por ciclo (máximo).
 */
export function purpurina({
  densidade = 0.004,
  forca = 1.3,
  cor = "#ffffff",
  formato = "cruz" as "ponto" | "cruz" | "estrela",
  piscadas = 2,
  nitidez = 6,
}: {
  densidade?: number;
  forca?: number;
  cor?: Color;
  formato?: "ponto" | "cruz" | "estrela";
  piscadas?: number;
  nitidez?: number;
} = {}): Layer {
  return (env) => {
    const [r, g, b] = colorOf(env, cor);
    const { width, height } = env;
    const count = Math.round(width * height * densidade);
    const points = Array.from({ length: count }, () => ({
      x: Math.floor(env.random() * width),
      y: Math.floor(env.random() * height),
      phase: env.random(),
      cycles: 1 + Math.floor(env.random() * piscadas),
      arm: env.random() < 0.25 ? 3 : 2,
    }));
    const buffer = new Float32Array(width * height);
    return {
      frame(t) {
        buffer.fill(0);
        for (const point of points) {
          const value = Math.max(0, Math.sin(TAU * (point.cycles * t + point.phase))) ** nitidez;
          if (value < 0.03) continue;
          stampMax(buffer, width, height, point.x, point.y, value);
          if (formato === "ponto") {
            for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
              stampMax(buffer, width, height, point.x + ox, point.y + oy, value * 0.35);
            }
            continue;
          }
          for (let step = 1; step <= point.arm; step++) {
            const falloff = value * (1 - step / (point.arm + 1));
            stampMax(buffer, width, height, point.x + step, point.y, falloff);
            stampMax(buffer, width, height, point.x - step, point.y, falloff);
            stampMax(buffer, width, height, point.x, point.y + step, falloff);
            stampMax(buffer, width, height, point.x, point.y - step, falloff);
          }
          if (formato === "estrela") {
            for (const [ox, oy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
              stampMax(buffer, width, height, point.x + ox, point.y + oy, value * 0.4);
            }
          }
        }
      },
      pixel(p) {
        const value = buffer[p.i]!;
        if (value > 0) blendInto(p, r, g, b, value * forca * p.s, "mistura");
      },
    };
  };
}

/** Facetas de cristal: a carta dividida em pedaços que acendem em momentos diferentes. */
export function facetas({ celulas = 46, forca = 0.55, bordas = 0.45, saturacao = 0.35 } = {}): Layer {
  return (env) => {
    const { width, height } = env;
    const seeds = Array.from({ length: celulas }, () => ({
      x: env.random() * width,
      y: env.random() * height,
      phase: env.random(),
      color: hsv(env.random(), saturacao),
    }));
    const cellOf = new Uint16Array(width * height);
    const edgeOf = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let best = Infinity;
        let second = Infinity;
        let bestIndex = 0;
        seeds.forEach((seed, index) => {
          const distance = (seed.x - x) ** 2 + (seed.y - y) ** 2;
          if (distance < best) {
            second = best;
            best = distance;
            bestIndex = index;
          } else if (distance < second) {
            second = distance;
          }
        });
        cellOf[y * width + x] = bestIndex;
        edgeOf[y * width + x] = clamp01(1 - (Math.sqrt(second) - Math.sqrt(best)) / 2.5);
      }
    }
    const light = new Float32Array(celulas);
    return {
      frame(t) {
        seeds.forEach((seed, index) => {
          light[index] = (0.5 - 0.5 * Math.cos(TAU * (t + seed.phase))) ** 3;
        });
      },
      pixel(p) {
        const cell = cellOf[p.i]!;
        const glow = light[cell]!;
        const [r, g, b] = seeds[cell]!.color;
        blendInto(p, r, g, b, forca * 0.45 * (0.3 + 0.7 * glow) * p.s, "mistura");
        blendInto(p, 255, 255, 255, forca * 0.6 * glow * p.s, "tela");
        const edge = edgeOf[p.i]!;
        if (edge > 0) blendInto(p, 255, 255, 255, edge * bordas * (0.4 + 0.6 * glow) * p.s, "mistura");
      },
    };
  };
}

/**
 * Metal: troca as cores da arte por um degradê metálico, do escuro (primeira cor) ao
 * claro (última), mantendo luz e sombra. `escovado` adiciona riscos horizontais.
 */
export function metal({ cores, forca = 0.5, escovado = 0 }: { cores: Color[]; forca?: number; escovado?: number }): Layer {
  return (env) => {
    const ramp = rampTable(cores.map((color) => colorOf(env, color)));
    const streaks = new Float32Array(env.height);
    if (escovado > 0) {
      let value = 0;
      for (let y = 0; y < env.height; y++) {
        value = value * 0.7 + (env.random() - 0.5) * 0.6;
        streaks[y] = value * escovado;
      }
    }
    return {
      pixel(p) {
        const k = Math.round(clamp01(luminance(p) + streaks[p.y]!) * 255) * 3;
        blendInto(p, ramp[k]!, ramp[k + 1]!, ramp[k + 2]!, forca * p.s, "mistura");
      },
    };
  };
}

/**
 * Névoa: manchas suaves e lentas, coloridas com o degradê `cores` (do valor baixo ao alto).
 * Serve para nebulosas, fumaça, luz entre folhas... `contraste` > 1 deixa as manchas mais definidas.
 */
export function nevoa({
  cores,
  forca = 0.5,
  escala = 3,
  movimento = 0.06,
  modo = "tela",
  contraste = 1,
}: {
  cores: Color[];
  forca?: number;
  escala?: number;
  movimento?: number;
  modo?: BlendMode;
  contraste?: number;
}): Layer {
  return (env) => {
    const ramp = rampTable(cores.map((color) => colorOf(env, color)));
    const noise = driftingNoise(env, escala, movimento);
    return {
      frame: noise.frame,
      pixel(p) {
        let value = noise.at(p);
        if (contraste !== 1) value = clamp01(0.5 + (value - 0.5) * contraste);
        const k = Math.round(value * 255) * 3;
        blendInto(p, ramp[k]!, ramp[k + 1]!, ramp[k + 2]!, forca * p.s, modo);
      },
    };
  };
}

/** Partículas que sobem (faíscas) ou descem (folhas, neve), balançando de lado. */
export function particulas({
  quantidade = 70,
  cor = "#ffb347",
  forca = 1,
  tamanho = 2,
  direcao = "sobe",
  balanco = 6,
}: {
  quantidade?: number;
  cor?: Color;
  forca?: number;
  tamanho?: number;
  direcao?: "sobe" | "desce";
  balanco?: number;
} = {}): Layer {
  return (env) => {
    const [r, g, b] = colorOf(env, cor);
    const { width, height } = env;
    const direction = direcao === "sobe" ? -1 : 1;
    const particles = Array.from({ length: quantidade }, () => ({
      x: env.random() * width,
      y: env.random(),
      cycles: env.random() < 0.6 ? 1 : 2,
      phase: env.random(),
      radius: tamanho * (0.6 + env.random() * 0.6),
      brightness: 0.5 + env.random() * 0.5,
    }));
    const buffer = new Float32Array(width * height);
    return {
      frame(t) {
        buffer.fill(0);
        for (const particle of particles) {
          let position = particle.y + direction * particle.cycles * t;
          position -= Math.floor(position);
          const cy = position * height;
          const cx = particle.x + balanco * Math.sin(TAU * (t * particle.cycles + particle.phase));
          const value = particle.brightness * Math.sin(Math.PI * position);
          const reach = Math.ceil(particle.radius + 1);
          for (let oy = -reach; oy <= reach; oy++) {
            for (let ox = -reach; ox <= reach; ox++) {
              const x = Math.round(cx) + ox;
              const y = Math.round(cy) + oy;
              const distance = Math.hypot(x - cx, y - cy);
              stampMax(buffer, width, height, x, y, value * clamp01(1 - distance / (particle.radius + 0.5)));
            }
          }
        }
      },
      pixel(p) {
        const value = buffer[p.i]!;
        if (value > 0) blendInto(p, r, g, b, value * forca * p.s, "mistura");
      },
    };
  };
}

/** Reflexo de água (cáusticas): linhas de luz onduladas que se movem. */
export function causticas({ cor = "#9ff6ff", forca = 0.5, escala = 5, nitidez = 6 } = {}): Layer {
  return (env) => {
    const [r, g, b] = colorOf(env, cor);
    const aspect = env.height / env.width;
    return {
      pixel(p, t) {
        const x = p.u * escala;
        const y = p.v * escala * aspect;
        const wx = x + 0.55 * Math.sin(TAU * (y * 0.8 + t));
        const wy = y + 0.55 * Math.sin(TAU * (x * 0.9 - t));
        const wave = (Math.sin(TAU * wx) + Math.sin(TAU * wy)) * 0.5;
        const line = (1 - Math.abs(wave)) ** nitidez;
        blendInto(p, r, g, b, line * forca * p.s, "tela");
      },
    };
  };
}

/** Raios em zigue-zague que piscam de vez em quando. */
export function raios({ quantidade = 3, cor = "#fff7a8", brilho = "#6fe3ff", forca = 1 } = {}): Layer {
  return (env) => {
    const core = colorOf(env, cor);
    const glowColor = colorOf(env, brilho);
    const { width, height } = env;
    const bolts = Array.from({ length: quantidade }, () => {
      const coreMap = new Float32Array(width * height);
      const glowMap = new Float32Array(width * height);
      let x = width * (0.15 + env.random() * 0.7);
      let y = -10;
      while (y < height) {
        const nx = x + (env.random() - 0.5) * 34;
        const ny = y + 16 + env.random() * 18;
        const steps = Math.ceil(Math.hypot(nx - x, ny - y));
        for (let step = 0; step <= steps; step++) {
          const px = x + ((nx - x) * step) / steps;
          const py = y + ((ny - y) * step) / steps;
          for (let oy = -8; oy <= 8; oy++) {
            for (let ox = -8; ox <= 8; ox++) {
              const sx = Math.round(px) + ox;
              const sy = Math.round(py) + oy;
              const distance = Math.hypot(sx - px, sy - py);
              stampMax(coreMap, width, height, sx, sy, clamp01(1.6 - distance));
              stampMax(glowMap, width, height, sx, sy, Math.exp(-(distance * distance) / 20));
            }
          }
        }
        x = nx;
        y = ny;
      }
      return { coreMap, glowMap, phase: env.random(), flash: 0 };
    });
    return {
      frame(t) {
        for (const bolt of bolts) {
          const q = (((t - bolt.phase) % 1) + 1) % 1;
          bolt.flash = q < 0.07 ? 1 : q < 0.14 ? 0.3 : q < 0.2 ? 0.75 : 0;
        }
      },
      pixel(p) {
        let glow = 0;
        let line = 0;
        for (const bolt of bolts) {
          if (!bolt.flash) continue;
          glow += bolt.glowMap[p.i]! * bolt.flash;
          line += bolt.coreMap[p.i]! * bolt.flash;
        }
        if (glow > 0) blendInto(p, glowColor[0], glowColor[1], glowColor[2], glow * forca * 0.7 * p.s, "tela");
        if (line > 0) blendInto(p, core[0], core[1], core[2], line * forca * p.s, "mistura");
      },
    };
  };
}

/** Linhas horizontais escuras, como tela antiga. `espaco` = distância entre as linhas. */
export function linhas({ forca = 0.35, espaco = 3 } = {}): Layer {
  return () => {
    let offset = 0;
    return {
      frame(t) {
        offset = Math.floor(t * espaco * 2) % espaco;
      },
      pixel(p) {
        if ((p.y + offset) % espaco === 0) blendInto(p, 0, 0, 0, forca * p.s, "mistura");
      },
    };
  };
}

/** Separa o vermelho e o azul da arte para os lados, como imagem com defeito. */
export function separacaoRgb({ deslocamento = 3, forca = 0.8 } = {}): Layer {
  return (env) => {
    const { width, base } = env;
    let offset = 0;
    return {
      frame(t) {
        offset = Math.round(deslocamento * (0.6 + 0.4 * Math.sin(TAU * t * 2)));
      },
      pixel(p) {
        const right = (p.y * width + Math.min(width - 1, p.x + offset)) * 3;
        const left = (p.y * width + Math.max(0, p.x - offset)) * 3;
        const a = Math.min(1, forca * p.s);
        p.r += (base[right]! - p.r) * a;
        p.b += (base[left + 2]! - p.b) * a;
      },
    };
  };
}

/** Faixas horizontais da arte que "pulam" para o lado em alguns quadros. */
export function fatias({ forca = 1, quantidade = 5, deslocamento = 14 } = {}): Layer {
  return (env) => {
    const { width, height, base } = env;
    const seed = Math.floor(env.random() * 1e9);
    const shifts = new Int16Array(height);
    return {
      frame(t) {
        shifts.fill(0);
        const random = mulberry32(seed + Math.round(t * 1000));
        if (random() > 0.45) return;
        for (let slice = 0; slice < quantidade; slice++) {
          const start = Math.floor(random() * height);
          const size = 4 + Math.floor(random() * 22);
          const shift = Math.round((random() - 0.5) * 2 * deslocamento);
          for (let y = start; y < Math.min(height, start + size); y++) shifts[y] = shift;
        }
      },
      pixel(p) {
        const shift = shifts[p.y]!;
        if (!shift) return;
        const source = (p.y * width + Math.min(width - 1, Math.max(0, p.x - shift))) * 3;
        const a = Math.min(1, forca * p.s);
        p.r += (base[source]! - p.r) * a;
        p.g += (base[source + 1]! - p.g) * a;
        p.b += (base[source + 2]! - p.b) * a;
      },
    };
  };
}

/** Manchas de várias cores que se misturam devagar, como aquarela. */
export function manchas({ forca = 0.4, escala = 2.2, saturacao = 0.55, movimento = 0.06 } = {}): Layer {
  return (env) => {
    const table = hueTable(saturacao);
    const noise = driftingNoise(env, escala, movimento);
    return {
      frame: noise.frame,
      pixel(p, t) {
        const value = noise.at(p);
        let hue = value * 1.4 + t;
        hue -= Math.floor(hue);
        const k = Math.floor(hue * 720) * 3;
        blendInto(p, table[k]!, table[k + 1]!, table[k + 2]!, forca * (0.6 + 0.4 * value) * p.s, "mistura");
      },
    };
  };
}

/** Uma cor só por cima da arte. */
export function tingir({ cor, forca = 0.3, modo = "mistura" }: { cor: Color; forca?: number; modo?: BlendMode }): Layer {
  return (env) => {
    const [r, g, b] = colorOf(env, cor);
    return {
      pixel(p) {
        blendInto(p, r, g, b, forca * p.s, modo);
      },
    };
  };
}
