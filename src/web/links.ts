import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../env.js";
import type { MediaSize } from "./imagens.js";

// Links temporários das imagens das cartas (/media/...). A página só recebe o link de uma carta
// depois do login, e só das cartas que a pessoa pode ver. O link leva uma validade, o tamanho e
// uma assinatura feita com um segredo do servidor, presa à pessoa que recebeu: não abre para
// outra pessoa, nem colado no navegador (o servidor também exige o login), nem depois de vencido.

/** O vencimento é arredondado para blocos de 6 horas: o link vale entre 6 e 12 horas. */
const windowSeconds = 6 * 60 * 60;

// Chave derivada de um segredo que já existe no .env: nenhuma variável nova é necessária.
const key = createHmac("sha256", env.DISCORD_CLIENT_SECRET).update("collectors:media-link:v2").digest();

function signature(path: string, size: string, viewerId: string, expires: number) {
  return createHmac("sha256", key).update([path, size, viewerId, expires].join("\n")).digest();
}

/** Link temporário para uma imagem do bucket, só para esta pessoa. */
export function signedMediaUrl(path: string, size: MediaSize, viewerId: string, now = Date.now()) {
  const expires = (Math.floor(now / 1000 / windowSeconds) + 2) * windowSeconds;
  return `/media/${path}?size=${size}&exp=${expires}&sig=${signature(path, size, viewerId, expires).toString("base64url")}`;
}

/** true se a assinatura for deste servidor, para esta imagem e pessoa, e ainda não tiver vencido. */
export function isValidMediaLink(path: string, query: URLSearchParams, viewerId: string, now = Date.now()) {
  const expires = Number(query.get("exp"));
  if (!Number.isSafeInteger(expires) || expires * 1000 <= now) return false;
  const received = Buffer.from(query.get("sig") ?? "", "base64url");
  const expected = signature(path, query.get("size") ?? "", viewerId, expires);
  return received.length === expected.length && timingSafeEqual(received, expected);
}
