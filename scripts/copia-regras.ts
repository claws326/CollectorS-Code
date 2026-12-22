import { existsSync, statSync } from "node:fs";
import { isAbsolute, parse, relative, resolve } from "node:path";
import { backupDays, isSyncedFolder, type Backup } from "../src/services/teste-fechado.js";

// Regras do npm run copia, separadas para o npm test conferir sem banco e sem .env.

/** Tabelas com dados do jogo e as colunas que ordenam a leitura. Tabela nova no schema.sql entra aqui (o npm test confere). */
export const tables: Record<string, string[]> = {
  user_cards: ["user_id", "card_id"],
  user_daily_pack: ["user_id"],
  user_progress: ["user_id"],
  user_rewards: ["user_id", "reward_id"],
  user_favorites: ["user_id", "card_id"],
  user_albums: ["user_id", "album_id"],
  user_profiles: ["user_id"],
  user_seen: ["user_id", "item"],
  pack_log: ["id"],
  pack_log_totals: ["day", "action"],
  daily_counts: ["day", "name"],
  trades: ["id"],
};

/** Por que não dá para gravar a cópia nesta pasta. null = pode. */
export function folderProblem(folder: string, project: string) {
  if (!isAbsolute(folder)) return `Escreva o caminho completo da pasta, por exemplo E:\\Copias. Recebi: ${folder}`;
  if (isSyncedFolder(folder)) return "Esta pasta parece ser copiada para a nuvem. A cópia tem dados de pessoas e as artes: escolha um HD externo ou uma pasta comum.";
  const inside = relative(resolve(project), resolve(folder));
  if (!inside || (!inside.startsWith("..") && !isAbsolute(inside))) return "Esta pasta fica dentro do projeto. Escolha outro lugar, de preferência um HD externo.";
  if (!existsSync(folder) || !statSync(folder).isDirectory()) return `Não achei a pasta ${folder}. Confira se o HD está ligado e crie a pasta antes.`;
  return null;
}

/** A cópia fica no mesmo disco do projeto? Só dá para saber no Windows, pela letra. */
export const isSameDrive = (folder: string, project: string) =>
  /^[a-z]:/i.test(folder) && parse(folder).root.toLowerCase() === parse(project).root.toLowerCase();

/** Arquivo de chaves (.env, .env.local…). O .env.example não tem segredo. */
export const isSecretFile = (path: string) => /(^|[\\/])\.env(\.(?!example$)[^\\/]*)?$/i.test(path);

/** Valores que nunca podem aparecer na cópia. */
export const secretValues = (values: Record<string, unknown>) =>
  Object.entries(values).flatMap(([name, value]) => (/(^|_)(TOKEN|SECRET|KEY)$/.test(name) && typeof value === "string" && value.length >= 8 ? [value] : []));

const namePattern = /^collectors-(\d{4}-\d{2}-\d{2})-\d{6}\.tar\.gz$/;

/** collectors-AAAA-MM-DD-HHMMSS.tar.gz, na hora deste computador. */
export function copyName(now = new Date()) {
  const two = (value: number) => String(value).padStart(2, "0");
  return `collectors-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.tar.gz`;
}

/** Cópias da pasta que já passaram de 30 dias. */
export function oldCopies(names: string[], now = new Date()) {
  const limit = now.getTime() - backupDays * 86_400_000;
  return names.filter((name) => {
    const day = namePattern.exec(name)?.[1];
    return day !== undefined && new Date(`${day}T23:59:59`).getTime() < limit;
  });
}

/**
 * SQL que devolve uma cópia a um banco novo e vazio, tudo ou nada. mark: palavra que não aparece nos dados,
 * usada para cercar os textos.
 */
export function restoreSql(backup: Backup, mark: string) {
  const quote = `$${mark}$`;
  const blocks = Object.entries(tables).flatMap(([table, keys]) => {
    const rows = backup.tabelas[table] ?? [];
    if (!rows.length) return [];
    const json = JSON.stringify(rows);
    if (json.includes(quote)) throw new Error("Rode de novo.");
    // O número da linha do histórico e das trocas é criado pelo próprio banco.
    const columns = Object.keys(rows[0]!).filter((column) => /^[a-z_]+$/.test(column) && !(column === "id" && keys[0] === "id")).join(", ");
    return [
      `insert into public.${table} (${columns})\nselect ${columns} from jsonb_populate_recordset(null::public.${table}, ${quote}${json}${quote}::jsonb);`,
      `do $$ begin if (select count(*) from public.${table}) <> ${rows.length} then raise exception 'A tabela ${table} ficou incompleta. Nada foi gravado.'; end if; end $$;`,
    ];
  });
  const filled = Object.keys(tables).map((table) => `exists (select 1 from public.${table})`).join("\n    or ");
  return `-- Devolve a cópia de ${backup.criadaEm} (banco ${backup.banco}) a um projeto NOVO e VAZIO do Supabase.
-- Tem dados de pessoas: apague este arquivo depois de usar.
begin;
do $$ begin
  if ${filled} then
    raise exception 'Este banco já tem dados. Nada foi mudado.';
  end if;
end $$;
${blocks.join("\n")}
commit;
`;
}
