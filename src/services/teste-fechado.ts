import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

// Arquivos do teste fechado, na pasta dados-do-teste (fora do Git, porque têm IDs de pessoas):
//   config.json          período do teste e contas da equipe (npm run numeros)
//   participantes.json   quem participou e aceitou receber a recompensa
//   relatorio-<data>.txt métricas guardadas antes de zerar (sem ID)
//   copia-<data>.json    cópia de segurança feita por npm run teste:zerar

/** Pasta dos arquivos. DADOS_DO_TESTE troca o lugar (usado nos testes). */
export const testFolder = () => process.env.DADOS_DO_TESTE || fileURLToPath(new URL("../../dados-do-teste/", import.meta.url));
export const backupDays = 30;

const id = z.string().regex(/^\d{1,20}$/, "Use o ID do Discord, só números, entre aspas.");
const day = z
  .string()
  .refine((value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value), "Use uma data que existe, no formato AAAA-MM-DD.")
  .nullable()
  .default(null);

const configSchema = z
  .object({
    /** Primeiro e último dia do teste. null = sem limite (vale tudo o que ainda está guardado). */
    inicio: day,
    fim: day,
    /** Quantas pessoas foram convidadas (contado à mão). */
    convidados: z.number().int().min(1).nullable().default(null),
    /** IDs do Discord que ficam fora da conta (o Pedro e a equipe). */
    "contas-da-equipe": z.array(id).default([]),
  })
  .refine((value) => !value.inicio || !value.fim || value.inicio <= value.fim, "A data de fim vem antes da data de início.");

const participantsSchema = z.object({ aceitaram: z.array(id).default([]) });

function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, raw: unknown, file: string): T {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;
  throw new Error(`${file} é inválido:\n${parsed.error.issues.map((issue) => `  • ${issue.path.join(".")}: ${issue.message}`).join("\n")}`);
}

export const parseConfig = (raw: unknown) => parse(configSchema, raw, "config.json");

function readJson(name: string): unknown {
  try {
    return JSON.parse(readFileSync(join(testFolder(), name), "utf-8"));
  } catch (error) {
    throw new Error(`Não consegui ler ${join(testFolder(), name)}: ${(error as Error).message}`);
  }
}

function writeJson(name: string, value: unknown) {
  mkdirSync(testFolder(), { recursive: true });
  writeFileSync(join(testFolder(), name), `${JSON.stringify(value, null, 2)}\n`);
}

/** Lê o período do teste. Na primeira vez, cria o arquivo em branco para preencher. */
export function readConfig() {
  if (!existsSync(join(testFolder(), "config.json"))) {
    writeJson("config.json", { inicio: null, fim: null, convidados: null, "contas-da-equipe": [] });
  }
  return parseConfig(readJson("config.json"));
}

/** Quem participou e aceitou a recompensa, sem repetição. [] = ainda sem lista. */
export function readParticipants(): string[] {
  if (!existsSync(join(testFolder(), "participantes.json"))) return [];
  return [...new Set(parse(participantsSchema, readJson("participantes.json"), "participantes.json").aceitaram)];
}

/** Guarda o relatório das métricas (só contagens, sem ID). */
export function saveReport(text: string, now = new Date()) {
  mkdirSync(testFolder(), { recursive: true });
  const path = join(testFolder(), `relatorio-${now.toISOString().slice(0, 19).replace(/[:T]/g, "-")}.txt`);
  writeFileSync(path, text);
  return path;
}

export function deleteParticipants() {
  rmSync(join(testFolder(), "participantes.json"), { force: true });
}

export type Backup = { /** Projeto do Supabase de onde veio. */ banco: string; criadaEm: string; apagarAte: string; tabelas: Record<string, Record<string, unknown>[]> };

/** Monta a cópia dos dados do banco, com o prazo de 30 dias. */
export function makeBackup(banco: string, tables: Backup["tabelas"], now = new Date()) {
  const backup: Backup = {
    banco,
    criadaEm: now.toISOString(),
    apagarAte: new Date(now.getTime() + backupDays * 86_400_000).toISOString().slice(0, 10),
    tabelas: tables,
  };
  return { name: `copia-${now.toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`, backup };
}

/** Grava a cópia e confere relendo o arquivo. Lança se algo não bater. */
export function saveBackup(banco: string, tables: Backup["tabelas"], now = new Date()) {
  const { name, backup } = makeBackup(banco, tables, now);
  writeJson(name, backup);
  const saved = readJson(name) as Backup;
  for (const [table, rows] of Object.entries(tables)) {
    if (saved.tabelas[table]?.length !== rows.length) throw new Error(`A cópia de ${table} ficou incompleta.`);
  }
  return { path: join(testFolder(), name), deleteBy: backup.apagarAte };
}

const backupNames = () => (existsSync(testFolder()) ? readdirSync(testFolder()).filter((name) => /^copia-.*\.json$/.test(name)) : []);

/** Nomes das cópias, da mais antiga para a mais nova. */
export const listBackups = () => backupNames().sort();
export const readBackup = (name: string) => readJson(name) as Backup;

/** Cópias que já passaram do prazo de 30 dias. */
export function expiredBackups(today = new Date().toISOString().slice(0, 10)) {
  return backupNames().filter((name) => (readJson(name) as Backup).apagarAte < today).map((name) => join(testFolder(), name));
}

/**
 * Tira uma pessoa das cópias e da lista de participantes. Cada arquivo é tratado separado: um arquivo
 * com erro não impede os outros. Devolve em quantos ela estava e os que não deu para ler.
 */
export function forgetPerson(userId: string) {
  let changed = 0;
  const failed: string[] = [];
  const attempt = (name: string, clean: () => boolean) => {
    try {
      if (clean()) changed++;
    } catch {
      failed.push(join(testFolder(), name));
    }
  };

  for (const name of backupNames()) {
    attempt(name, () => {
      const backup = readJson(name) as Backup;
      let found = false;
      for (const [table, rows] of Object.entries(backup.tabelas)) {
        const kept = rows.filter((row) => row.user_id !== userId);
        found ||= kept.length !== rows.length;
        backup.tabelas[table] = kept;
        // Nas trocas, sai só o ID dela: a outra pessoa continua no registro.
        for (const row of kept) {
          for (const column of ["from_id", "to_id"]) {
            if (row[column] !== userId) continue;
            row[column] = null;
            found = true;
          }
        }
      }
      if (found) writeJson(name, backup);
      return found;
    });
  }
  attempt("participantes.json", () => {
    const participants = readParticipants();
    if (!participants.includes(userId)) return false;
    writeJson("participantes.json", { aceitaram: participants.filter((entry) => entry !== userId) });
    return true;
  });
  return { changed, failed };
}

/** Pasta que um programa de nuvem copia sozinho: não serve para guardar dados de pessoas. */
export function isSyncedFolder(path: string) {
  return /onedrive|dropbox|google ?drive|icloud|meu drive|my drive/i.test(path);
}
