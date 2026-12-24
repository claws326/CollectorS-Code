import sharp from "sharp";

// Versão da carta para as mensagens do Discord: sempre pequena. No chat qualquer pessoa pode
// salvar uma imagem, então a carta em tamanho cheio nunca é enviada.
// Sem marca-d'água escrita desde 23/12/2026, por decisão do Pedro (o contrato não exige marca).
// O nome watermarkedCard ficou para não mudar todos os lugares que o usam: toda carta do bot passa por aqui.

export const discordWidth = 240;
export const discordHeight = 336;
/**
 * Largura da imagem enviada: a carta à esquerda e uma faixa transparente à direita.
 * É ela que deixa todas as embeds com a mesma largura (os textos cabem dentro dela).
 */
export const embedImageWidth = 320;
/** Aumente ao mudar a cópia do Discord (tamanho ou marca), para refazer os GIFs guardados em cache. */
export const watermarkVersion = 3;

/** Carta pequena com a faixa transparente à direita, pronta para uma embed. */
export async function embedCardImage(image: Buffer) {
  return sharp(await watermarkedCard(image))
    .ensureAlpha()
    .extend({ right: embedImageWidth - discordWidth, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
}

/** Cópia pequena da carta (240×336), em PNG. */
export function watermarkedCard(image: Buffer) {
  return sharp(image).resize(discordWidth, discordHeight, { fit: "cover" }).png().toBuffer();
}
