import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../env.js";

// Links temporários das imagens das cartas (/media/...). A página só recebe o link de uma carta
// depois do login, e só das cartas que a pessoa pode ver. O link leva uma validade e uma
// assinatura feita com um segredo do servidor: sem ela, ou depois de vencido, a imagem não abre.

/**
 * O vencimento é arredondado para blocos de 6 horas: o link fica igual dentro do bloco (e o
 * navegador reaproveita a imagem já baixada) e vale entre 6 e 12 horas.
 */
const windowSeconds = 6 * 60 * 60;

// Chave derivada de um segredo que já existe no .env: nenhuma variável nova é necessária.
const key = createHmac("sha256", env.DISCORD_CLIENT_SECRET).update("collectors:media-link:v1").digest();

function signature(path: string, expires: number) {
  return createHmac("sha256", key).update(`${path}\n${expires}`).digest();
}

/** Link temporário para uma imagem do bucket. */
export function signedMediaUrl(path: string, now = Date.now()) {
  const expires = (Math.floor(now / 1000 / windowSeconds) + 2) * windowSeconds;
  return `/media/${path}?exp=${expires}&sig=${signature(path, expires).toString("base64url")}`;
}

/** true se a assinatura for deste servidor, para esta imagem, e ainda não tiver vencido. */
export function isValidMediaLink(path: string, query: URLSearchParams, now = Date.now()) {
  const expires = Number(query.get("exp"));
  if (!Number.isSafeInteger(expires) || expires * 1000 <= now) return false;
  const received = Buffer.from(query.get("sig") ?? "", "base64url");
  const expected = signature(path, expires);
  return received.length === expected.length && timingSafeEqual(received, expected);
}
