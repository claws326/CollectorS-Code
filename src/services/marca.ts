import sharp from "sharp";

// Versão da carta para as mensagens do Discord: pequena e com marca-d'água. No chat qualquer
// pessoa pode salvar uma imagem, então a carta em tamanho cheio nunca é enviada.
// A marca é uma camada na cópia enviada: a arte original e a carta no bucket não mudam.

export const discordWidth = 240;
export const discordHeight = 336;
/** Aumente ao mudar o desenho da marca, para refazer os GIFs guardados em cache. */
export const watermarkVersion = 1;

const text = "CollectorS";

/** Nome repetido na diagonal, claro com contorno escuro: aparece em artes claras e escuras. */
const watermark = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${discordWidth}" height="${discordHeight}">
    <g transform="rotate(-30 ${discordWidth / 2} ${discordHeight / 2})" text-anchor="middle" font-family="Segoe UI, DejaVu Sans, Arial, sans-serif" font-size="26" font-weight="700" fill="#ffffff" fill-opacity="0.42" stroke="#000000" stroke-opacity="0.35" stroke-width="0.8">
      ${[-100, 0, 100].map((offset) => `<text x="${discordWidth / 2}" y="${discordHeight / 2 + 9 + offset}">${text}</text>`).join("")}
    </g>
  </svg>`,
);

/** Cópia pequena e marcada da carta, em PNG. */
export function watermarkedCard(image: Buffer) {
  return sharp(image)
    .resize(discordWidth, discordHeight, { fit: "cover" })
    .composite([{ input: watermark }])
    .png()
    .toBuffer();
}
