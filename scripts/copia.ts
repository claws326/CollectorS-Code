import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, copyFileSync, cpSync, createReadStream, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { env } from "../src/env.js";
import { backupDays, makeBackup } from "../src/services/teste-fechado.js";
import { MissingTable, readAll, type Row } from "./banco.js";
import { stop } from "./comum.js";
import { copyName, folderProblem, isSameDrive, isSecretFile, oldCopies, secretValues, tables } from "./copia-regras.js";

// npm run copia E:\Copias
// Junta em um arquivo só o código com o histórico, a pasta do catálogo com as imagens originais e os dados do banco.
// Só lê o projeto e o banco. Nunca leva o .env, não envia nada e não apaga cópias antigas.
// As imagens são copiadas como arquivos fechados: nada aqui abre ou mostra uma arte.

const root = fileURLToPath(new URL("..", import.meta.url));
const folder = process.argv.slice(2).filter((argument) => !argument.startsWith("--")).join(" ").trim();
if (!folder) stop("Diga em qual pasta guardar, de preferência em um HD externo. Exemplo: npm run copia E:\\Copias");
const problem = folderProblem(folder, root);
if (problem) stop(problem);

// Pasta de trabalho com dados de pessoas: some no fim, dê certo ou não.
const work = mkdtempSync(join(tmpdir(), "collectors-copia-"));
const target = join(folder, copyName());
const partial = `${target}.parcial`;
let creatingPartial = false;
process.on("exit", () => {
  rmSync(work, { recursive: true, force: true });
  if (creatingPartial) rmSync(partial, { force: true });
});
process.on("SIGINT", () => stop("Cópia cancelada."));

const git = (...parameters: string[]) =>
  execFileSync("git", parameters, { cwd: root, encoding: "utf-8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });

/** Roda um programa com a entrada e a saída ligadas a arquivos. */
function run(program: string, parameters: string[], cwd: string, files: { input?: number; output?: number } = {}) {
  return new Promise<void>((done, fail) => {
    const child = spawn(program, parameters, { cwd, stdio: [files.input ?? "ignore", files.output ?? "ignore", "pipe"] });
    let errors = "";
    child.stderr!.on("data", (text) => (errors += text));
    child.on("error", fail);
    child.on("close", (code) => (code === 0 ? done() : fail(new Error(errors.trim() || `${program} parou com o código ${code}`))));
  });
}
// O tar do próprio Windows. O que vem com o Git entende "E:" como o nome de outro computador.
const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";

const listFiles = (path: string): string[] =>
  readdirSync(path, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? listFiles(join(path, entry.name)) : [join(path, entry.name)]));

async function hashOf(path: string) {
  const hash = createHash("sha256");
  for await (const part of createReadStream(path)) hash.update(part as Buffer);
  return hash.digest("hex");
}

/** Procura as chaves do .env em um texto que chega aos pedaços. */
async function hasSecret(source: AsyncIterable<Buffer | string>) {
  const secrets = secretValues({ ...process.env, ...env });
  const overlap = Math.max(0, ...secrets.map((secret) => secret.length));
  let end = "";
  for await (const part of source) {
    const text = end + (typeof part === "string" ? part : part.toString("latin1"));
    if (secrets.some((secret) => text.includes(secret))) return true;
    end = text.slice(-overlap);
  }
  return false;
}

// ---------------------------------------------------------------- 1. código
async function saveCode(stage: string) {
  if (git("log", "--all", "--format=", "--name-only").split("\n").some(isSecretFile)) {
    stop("O histórico do Git tem um arquivo .env. Nada foi copiado: as chaves iriam junto. Troque as chaves e peça ajuda para limpar o histórico.");
  }
  const history = spawn("git", ["log", "--all", "-p", "--format=%B"], { cwd: root, stdio: ["ignore", "pipe", "ignore"] });
  if (await hasSecret(history.stdout)) stop("O histórico do Git tem uma das chaves do .env. Nada foi copiado. Troque essa chave e peça ajuda para limpar o histórico.");

  git("bundle", "create", join(stage, "codigo.bundle"), "--all");
  // O que ainda não virou commit vai à parte, para não se perder.
  const loose = git("ls-files", "-z", "--modified", "--others", "--exclude-standard").split("\0")
    .concat(git("diff", "--cached", "--name-only", "-z").split("\0"));
  const files = [...new Set(loose)].filter((file) => file && !isSecretFile(file) && existsSync(join(root, file)));
  for (const file of files) {
    const copy = join(stage, "mudancas-sem-commit", file);
    mkdirSync(dirname(copy), { recursive: true });
    copyFileSync(join(root, file), copy);
  }
  return { head: git("rev-parse", "HEAD").trim(), loose: files.length };
}

// ---------------------------------------------------------------- 2. catálogo
function saveCatalog(stage: string) {
  const previews = join(root, "catalog", "previews");
  // As prévias são geradas de novo pelo catalog:upload.
  cpSync(join(root, "catalog"), join(stage, "catalogo"), { recursive: true, filter: (path) => path !== previews && !isSecretFile(path) });
  return listFiles(join(stage, "catalogo")).length;
}

// ---------------------------------------------------------------- 3. banco
async function saveDatabase(stage: string) {
  const saved: Record<string, Row[]> = {};
  const missing: string[] = [];
  for (const table of Object.keys(tables)) {
    try {
      saved[table] = await readAll(table);
    } catch (error) {
      if (!(error instanceof MissingTable)) throw error;
      missing.push(table);
    }
  }
  if (!saved.user_cards || !saved.user_daily_pack) throw new Error("as tabelas principais não existem neste banco");
  const { name, backup } = makeBackup(new URL(env.SUPABASE_URL).hostname.split(".")[0]!, saved);
  mkdirSync(join(stage, "banco"));
  writeFileSync(join(stage, "banco", name), JSON.stringify(backup));
  const rows = Object.fromEntries(Object.entries(saved).map(([table, list]) => [table, list.length]));
  return { name, deleteBy: backup.apagarAte, rows, missing };
}

const brazilianDay = (day: string) => day.split("-").reverse().join("/");

const guide = (deleteBy: string, database: string) => `CÓPIA DE SEGURANÇA DA COLLECTORS

Esta cópia tem DADOS DE PESSOAS e as ARTES ORIGINAIS. Não coloque em pasta pública, na nuvem nem em grupo.
Apague este arquivo até ${brazilianDay(deleteBy)} (${backupDays} dias). Antes disso, faça uma nova.

O que NÃO está aqui: o arquivo .env (as chaves) e a pasta dados-do-teste. Guarde o .env à parte, em lugar seguro.

COMO RECUPERAR EM OUTRO COMPUTADOR
1. Instale o Git e o Node.js. Abra o terminal nesta pasta, já extraída.
2. git clone codigo.bundle Plataform
3. Copie o conteúdo da pasta catalogo para dentro de Plataform/catalog, por cima.
   Se existir a pasta mudancas-sem-commit, copie o conteúdo dela para dentro de Plataform, por cima.
4. Coloque o seu .env dentro de Plataform.
5. Dentro de Plataform: npm install
6. npm run conferir, e siga o que ele disser.
Se o Supabase continua no ar, acabou: os dados das pessoas estão lá. Não faça a parte abaixo.

SÓ SE O BANCO DO SUPABASE TAMBÉM SE PERDEU
1. Crie um projeto novo no Supabase e rode supabase/schema.sql no SQL Editor.
2. Troque SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no .env pelas do projeto novo.
3. Crie a pasta Plataform/dados-do-teste e copie banco/${database} para dentro dela.
4. Alguém pediu para apagar os dados depois desta cópia? Para cada pessoa: npm run teste:esquecer <ID do Discord>
5. npm run copia:banco cria um arquivo devolver-....sql em dados-do-teste. Rode esse arquivo no SQL Editor e depois apague-o.
6. npm run catalog:upload, para enviar as imagens de novo.
7. npm run conferir
`;

// ---------------------------------------------------------------- conferência
/** Abre o arquivo pronto em outra pasta e compara tudo com o que foi copiado. */
async function verify(file: string, expected: Map<string, string>, head: string, rows: Record<string, number>, database: string) {
  const opened = join(work, "conferir");
  mkdirSync(opened);
  const input = openSync(file, "r");
  try {
    await run(tar, ["-xzf", "-"], opened, { input });
  } finally {
    closeSync(input);
  }
  const found = listFiles(opened);
  if (found.length !== expected.size) throw new Error(`esperava ${expected.size} arquivos e achei ${found.length}`);
  for (const path of found) {
    const name = relative(opened, path);
    if ((await hashOf(path)) !== expected.get(name)) throw new Error(`o arquivo ${name} ficou diferente`);
  }
  const clone = join(work, "clone");
  execFileSync("git", ["clone", "-q", "--no-checkout", join(opened, "codigo.bundle"), clone], { stdio: "pipe" });
  if (execFileSync("git", ["rev-parse", "HEAD"], { cwd: clone, encoding: "utf-8" }).trim() !== head) throw new Error("o código não ficou no último commit");
  const backup = JSON.parse(readFileSync(join(opened, "banco", database), "utf-8")) as { tabelas: Record<string, Row[]> };
  for (const [table, count] of Object.entries(rows)) if (backup.tabelas[table]?.length !== count) throw new Error(`a tabela ${table} ficou incompleta`);
}

// ---------------------------------------------------------------- programa
const stage = join(work, "copia");
mkdirSync(stage);
console.log("\nFazendo a cópia. Com o bot parado ela fica mais exata, porque ninguém ganha carta no meio.\n");
try {
  const code = await saveCode(stage);
  const files = saveCatalog(stage);
  const database = await saveDatabase(stage).catch((error: Error) => stop(/fetch failed/i.test(error.message) ? "Não consegui falar com o Supabase. Confira a internet e se o projeto não está pausado no painel dele. Nenhuma cópia foi feita." : `Não consegui ler o banco. Nenhuma cópia foi feita. (${error.message})`));
  writeFileSync(join(stage, "LEIA-ME.txt"), guide(database.deleteBy, database.name).replaceAll("\n", "\r\n"));

  const expected = new Map<string, string>();
  for (const path of listFiles(stage)) {
    if (await hasSecret(createReadStream(path))) stop(`O arquivo ${relative(stage, path)} tem uma das chaves do .env. Nenhuma cópia foi feita. Tire a chave dele antes.`);
    expected.set(relative(stage, path), await hashOf(path));
  }

  const output = openSync(partial, "wx");
  creatingPartial = true;
  try {
    await run(tar, ["-czf", "-", "."], stage, { output });
  } finally {
    closeSync(output);
  }
  await verify(partial, expected, code.head, database.rows, database.name);
  if (existsSync(target)) throw new Error("já existe uma cópia com este nome");
  renameSync(partial, target);
  creatingPartial = false;

  console.log(`✓ Cópia feita e conferida: ${target}
  Tamanho: ${(statSync(target).size / 1024 / 1024).toFixed(1).replace(".", ",")} MB
  Código:  todo o histórico${code.loose ? `, mais ${code.loose} arquivo(s) ainda sem commit` : ""}
  Imagens: pasta do catálogo, ${files} arquivos
  Banco:   ${database.rows.user_cards} linhas de cartas, de ${database.rows.user_daily_pack} pessoa(s)${database.missing.length ? `\n  Ainda não existem no banco: ${database.missing.join(", ")} (normal antes da 011)` : ""}

⚠ O .env NÃO está na cópia. Guarde-o à parte, em lugar seguro, como um gerenciador de senhas. Sem ele, dá para criar chaves novas nos painéis do Discord e do Supabase.
⚠ A pasta dados-do-teste também não está.
⚠ A cópia tem dados de pessoas e as artes originais: nunca coloque em pasta pública, na nuvem ou em grupo.
⚠ Apague esta cópia até ${brazilianDay(database.deleteBy)} (${backupDays} dias). Quem apaga os dados no app precisa sumir das cópias também.`);
  if (isSameDrive(folder, root)) console.log("⚠ Esta pasta fica no mesmo disco do projeto. Se ele quebrar, a cópia se perde junto: use um HD externo.");
  const old = oldCopies(readdirSync(folder));
  if (old.length) console.log(`⚠ Passaram de ${backupDays} dias. Apague você mesmo:\n  ${old.map((name) => join(folder, name)).join("\n  ")}`);
  console.log("\nPara recuperar: abra o arquivo e siga o LEIA-ME.txt.\n");
} catch (error) {
  const { code, message } = error as NodeJS.ErrnoException;
  stop(code === "ENOSPC" || /no space|not enough space/i.test(message) ? "Faltou espaço no disco. Nenhuma cópia ficou gravada." : `A cópia não deu certo e não ficou gravada. (${message})`);
}
process.exit(0);
