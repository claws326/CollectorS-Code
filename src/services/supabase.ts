import { createClient } from "@supabase/supabase-js";
import { env } from "../env.js";
import { isValidStoragePath } from "./catalog-schema.js";

export { isValidStoragePath };

// Cliente com a service_role: só existe no servidor do bot, nunca no navegador.
export const supabase = createClient(
  env.SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } },
);

type CachedFile = { body: Buffer; contentType: string; at: number };
const fileCache = new Map<string, CachedFile>();
const fileCacheTtl = 10 * 60 * 1000;
const fileCacheMaxEntries = 200;

/**
 * Baixa um arquivo do Storage, com cache curto em memória.
 * O bucket é PRIVADO (proteção das artes): só o servidor, com a chave service_role, consegue ler.
 * Ninguém de fora acessa as imagens direto no Supabase.
 */
export async function fetchStorageFile(path: string): Promise<CachedFile> {
  if (!isValidStoragePath(path)) {
    throw new Error(`Caminho de arquivo inválido: ${path}`);
  }

  const cached = fileCache.get(path);
  if (cached && Date.now() - cached.at < fileCacheTtl) return cached;

  const { data, error } = await supabase.storage.from(env.SUPABASE_STORAGE_BUCKET).download(path);
  if (error || !data) {
    throw new Error(`Storage não entregou ${path}: ${error?.message ?? "arquivo vazio"}`);
  }

  const file: CachedFile = {
    body: Buffer.from(await data.arrayBuffer()),
    contentType: data.type || "application/octet-stream",
    at: Date.now(),
  };

  if (fileCache.size >= fileCacheMaxEntries) {
    const oldest = fileCache.keys().next().value;
    if (oldest) fileCache.delete(oldest);
  }
  fileCache.set(path, file);
  return file;
}
