import type { IncomingMessage } from "node:http";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";

// Os textos da página (programa, visual e catálogo) vão compactados: cerca de um terço do peso.
// As imagens já são compactadas e ficam como estão.

const toGzip = promisify(gzip);
const toBrotli = promisify(brotliCompress);

export type Encoding = "br" | "gzip";

/** A melhor forma que o navegador aceita. null = manda sem compactar. */
export function encodingFor(accepted: IncomingMessage["headers"]["accept-encoding"]): Encoding | null {
  const names = String(accepted ?? "")
    .split(",")
    .map((part) => part.trim().split(";"))
    .filter(([, quality]) => !/^\s*q=0(\.0*)?\s*$/.test(quality ?? ""))
    .map(([name]) => name!.trim().toLowerCase());
  return names.includes("br") ? "br" : names.includes("gzip") ? "gzip" : null;
}

/** quality: 11 aperta mais e demora (arquivos que ficam guardados); 5 é rápido (respostas feitas na hora). */
export const compact = (body: Buffer | string, encoding: Encoding, quality: 5 | 11) =>
  encoding === "br"
    ? toBrotli(body, { params: { [constants.BROTLI_PARAM_QUALITY]: quality } })
    : toGzip(body, { level: quality === 11 ? 9 : 6 });

const files = new Map<string, Promise<Buffer>>();

/** Arquivo da página já compactado, guardado na memória. version muda quando o arquivo muda. */
export function compactFile(path: string, version: number, encoding: Encoding, read: () => Promise<Buffer>) {
  const key = `${encoding}:${version}:${path}`;
  let task = files.get(key);
  if (!task) {
    task = read().then((body) => compact(body, encoding, 11));
    files.set(key, task);
    task.catch(() => files.delete(key));
  }
  return task;
}
