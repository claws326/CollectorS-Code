// Textos com tamanho fixo nas embeds. O Discord estica a embed conforme o texto, então cada
// parte é quebrada (ou cortada com "…") antes, para nunca passar da largura da imagem da carta.

/** Linha vazia que o Discord não apaga (espaço de largura zero). */
export const blankLine = "\u200b";

/** Largura aproximada de um caractere, em relação ao tamanho da letra. */
function charWidth(char: string) {
  if (/[ijlI.,:;!|'’]/.test(char)) return 0.26;
  if (/[\sfrt()\-·"]/.test(char)) return 0.34;
  if (/[mwMW@%—…]/.test(char)) return 0.88;
  if (/[A-ZÀ-Ý]/.test(char)) return 0.69;
  if (/[\u2190-\u2bff\u3000-\uffff]|[\u{1f000}-\u{1faff}]/u.test(char)) return 1.3;
  return 0.56;
}

export function textWidth(text: string, fontSize: number) {
  return [...text].reduce((sum, char) => sum + charWidth(char), 0) * fontSize;
}

/** Corta o texto com "…" para caber em uma linha. */
export function fitLine(text: string, maxWidth: number, fontSize: number) {
  if (textWidth(text, fontSize) <= maxWidth) return text;
  let kept = [...text];
  while (kept.length && textWidth(`${kept.join("")}…`, fontSize) > maxWidth) kept = kept.slice(0, -1);
  // Prefere parar no fim de uma palavra; uma palavra gigante é cortada no meio mesmo.
  const cut = kept.join("");
  const lastSpace = cut.lastIndexOf(" ");
  const whole = text[cut.length] !== " " && lastSpace > cut.length / 2 ? cut.slice(0, lastSpace) : cut;
  return `${whole.replace(/[\s,;:.]+$/, "")}…`;
}

/** Quebra o texto em exatamente `count` linhas: completa com linhas vazias ou corta com "…". */
export function fixedLines(text: string, count: number, maxWidth: number, fontSize: number) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  while (words.length && lines.length < count) {
    if (lines.length === count - 1) {
      lines.push(fitLine(words.splice(0).join(" "), maxWidth, fontSize));
      break;
    }
    let line = words.shift()!;
    while (words.length && textWidth(`${line} ${words[0]}`, fontSize) <= maxWidth) line += ` ${words.shift()}`;
    lines.push(fitLine(line, maxWidth, fontSize));
  }
  while (lines.length < count) lines.push(blankLine);
  return lines;
}
