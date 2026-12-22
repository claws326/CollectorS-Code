import sharp from "sharp";

// Versão da carta para as mensagens do Discord: pequena e com marca-d'água. No chat qualquer
// pessoa pode salvar uma imagem, então a carta em tamanho cheio nunca é enviada.
// A marca é uma camada na cópia enviada: a arte original e a carta no bucket não mudam.

export const discordWidth = 240;
export const discordHeight = 336;
/**
 * Largura da imagem enviada: a carta à esquerda e uma faixa transparente à direita.
 * É ela que deixa todas as embeds com a mesma largura (os textos cabem dentro dela).
 */
export const embedImageWidth = 320;
/** Aumente ao mudar o desenho da marca, para refazer os GIFs guardados em cache. */
export const watermarkVersion = 2;

const text = "CollectorS";

/** Altura da marca: distância da borda de baixo até o meio do nome (0.3 = 30% da carta). */
const distanceFromBottom = 0.3;
const fontSize = 30;

/** Nome uma vez só, reto, como um rodapé; claro com contorno escuro para aparecer em qualquer arte. */
const centerY = discordHeight * (1 - distanceFromBottom);
const watermark = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${discordWidth}" height="${discordHeight}">
    <text x="${discordWidth / 2}" y="${centerY + fontSize * 0.35}" text-anchor="middle" font-family="Segoe UI, DejaVu Sans, Arial, sans-serif" font-size="${fontSize}" font-weight="700" fill="#ffffff" fill-opacity="0.6" stroke="#000000" stroke-opacity="0.4" stroke-width="0.8">${text}</text>
  </svg>`,
);

/** Carta marcada com a faixa transparente à direita, pronta para uma embed. */
export async function embedCardImage(image: Buffer) {
  return sharp(await watermarkedCard(image))
    .ensureAlpha()
    .extend({ right: embedImageWidth - discordWidth, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
}

/** Cópia pequena e marcada da carta, em PNG. */
export function watermarkedCard(image: Buffer) {
  return sharp(image)
    .resize(discordWidth, discordHeight, { fit: "cover" })
    .composite([{ input: watermark }])
    .png()
    .toBuffer();
}
