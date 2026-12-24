import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { RenderManifest } from "../src/services/catalog-schema.js";
import { readCatalog, stop } from "./comum.js";
import { describe, nextSteps, type State } from "./passos.js";

// npm run conferir: diz em que passo está a instalação e qual é o próximo.
// Só lê: não muda nada no banco, no Supabase nem na pasta. Não mostra chaves nem abre imagens
// (das imagens, lê só a lista de nomes).

const root = fileURLToPath(new URL("../", import.meta.url));
const baseTables = ["user_cards", "user_daily_pack", "user_favorites", "user_albums", "user_profiles"];

// ---------------------------------------------------------------- configuração
try {
  process.loadEnvFile(join(root, ".env"));
} catch {
  // Sem o arquivo, a conferência abaixo diz o que falta.
}
const needed = ["BOT_TOKEN", "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"];
const blank = needed.filter((name) => !process.env[name]?.trim());
if (blank.length) stop(`Falta preencher no arquivo .env: ${blank.join(", ")}.`);

const { env } = await import("../src/env.js");
const { isMissing } = await import("../src/services/banco.js");
const { supabase } = await import("../src/services/supabase.js");

/** Erro que não é "falta a migração": quase sempre internet, projeto pausado ou chave errada. */
function unreachable(error: { message?: string; code?: string }): never {
  const wrongKey = /api key|jwt|unauthorized|permission denied/i.test(error.message ?? "") || error.code === "PGRST301";
  return stop(
    wrongKey
      ? "O Supabase recusou a chave. Confira SUPABASE_SERVICE_ROLE_KEY no .env."
      : "Não consegui falar com o Supabase. Confira a internet e se o projeto não está pausado no painel dele. Nada foi mudado.",
  );
}

// ---------------------------------------------------------------- banco
async function findMissingTable() {
  for (const table of baseTables) {
    const { error } = await supabase.from(table).select("user_id").limit(1);
    if (error && isMissing(error)) return table;
    if (error) unreachable(error);
  }
  return null;
}

/** Quantos registros ainda usam os códigos trocados pela 010 (lidos do próprio arquivo dela). */
async function countOldIds() {
  const sql = readFileSync(join(root, "supabase/migrations/010_ids_das_cartas.sql"), "utf-8");
  const ids = [...sql.matchAll(/\('(exemplo-[a-z0-9-]+)', 'carta-/g)].map((match) => match[1]!);
  let found = 0;
  for (const [table, column] of [["user_cards", "card_id"], ["user_favorites", "card_id"], ["user_profiles", "showcase_card_id"]] as const) {
    const { data, error } = await supabase.from(table).select(column).in(column, ids).limit(1000);
    if (error) unreachable(error);
    found += data.length;
  }
  const { data, error } = await supabase.from("user_albums").select("layout").limit(1000);
  if (error) unreachable(error);
  return found + data.filter(({ layout }) => layout && ids.some((id) => id in (layout as object))).length;
}

/** Servidores do Discord gravados antes da 011. Apagar é escolha do dono: não entra nos passos. */
async function hasOldServers() {
  const { data, error } = await supabase.from("user_cards").select("user_id").not("guild_id", "is", null).limit(1);
  return !error && data.length > 0;
}

/**
 * Versão da 011. Pergunta por algo que só a versão atual tem: grant_card com p_reward. A pessoa "0" não existe,
 * então a função para no "UNKNOWN_USER", antes de gravar qualquer coisa.
 */
async function migration11(): Promise<State["migration11"]> {
  const { error } = await supabase.rpc("grant_card", { p_user_id: "0", p_card_id: "conferir", p_reward: null });
  if (error?.message?.includes("UNKNOWN_USER")) return "atual";
  if (error && !isMissing(error)) unreachable(error);
  const { error: tableError } = await supabase.from("user_progress").select("user_id").limit(1);
  if (tableError && !isMissing(tableError)) unreachable(tableError);
  return tableError ? "falta" : "antiga";
}

/** A 012 foi rodada? Só lê: a lista de perfis abertos, pedindo um nome. */
async function migration12(): Promise<State["migration12"]> {
  const { error } = await supabase.rpc("list_players", { p_offset: 0, p_limit: 1 });
  if (error && !isMissing(error)) unreachable(error);
  return error ? "falta" : "atual";
}

/** A 013 foi rodada? Só lê: pede para concluir a troca 0, que não existe (a função para antes de gravar). */
async function migration13(): Promise<State["migration13"]> {
  const { error } = await supabase.rpc("finish_trade", { p_trade_id: 0, p_timezone: "UTC", p_rules: {} });
  if (error && !isMissing(error)) unreachable(error);
  return error ? "falta" : "atual";
}

// ---------------------------------------------------------------- imagens
async function checkImages(): Promise<Pick<State, "bucket" | "missingImages" | "testArt">> {
  const file = join(root, "catalog/gerado.json");
  const manifest: RenderManifest = existsSync(file) ? (JSON.parse(readFileSync(file, "utf-8")) as RenderManifest) : { cards: {} };
  const cards = readCatalog().cards.filter((card) => card.active);
  const tests = cards.filter((card) => card.test);
  const neutral = tests.filter((card) => manifest.cards?.[card.id]?.neutral).length;
  const testArt = !tests.length ? "sem cartas de teste" : neutral === tests.length ? "neutra" : neutral ? "misturada" : "de teste";

  const { data: buckets, error } = await supabase.storage.listBuckets();
  if (error) unreachable(error);
  const bucket = buckets.find((entry) => entry.name === env.SUPABASE_STORAGE_BUCKET);
  if (!bucket) return { bucket: null, missingImages: [], testArt };

  const names = new Set<string>();
  for (const folder of ["", "cartas"]) {
    const { data, error: listError } = await supabase.storage.from(bucket.name).list(folder, { limit: 1000 });
    if (listError) unreachable(listError);
    data.forEach((entry) => names.add(folder ? `${folder}/${entry.name}` : entry.name));
  }
  const missingImages = cards
    .filter((card) => {
      const path = card.frame === "nenhuma" ? card.image : manifest.cards?.[card.id]?.image;
      return !path || !names.has(path);
    })
    .map((card) => card.name);
  return { bucket: bucket.public ? "publico" : "privado", missingImages, testArt };
}

// ---------------------------------------------------------------- programa
/** Hora da mudança mais nova em uma pasta ou arquivo. */
function newest(path: string): number {
  if (!existsSync(path)) return 0;
  const info = statSync(path);
  if (!info.isDirectory()) return info.mtimeMs;
  return Math.max(0, ...readdirSync(path).map((name) => newest(join(path, name))));
}

function checkBuild(): State["build"] {
  const server = newest(join(root, "dist/index.js"));
  const page = newest(join(root, "web/dist/index.html"));
  if (!server || !page) return "falta";
  const pageCode = Math.max(newest(join(root, "web/src")), newest(join(root, "web/index.html")));
  return newest(join(root, "src")) > server || pageCode > page ? "antiga" : "atual";
}

const isRunning = () =>
  fetch(`http://localhost:${env.PORT}/api/health`, { signal: AbortSignal.timeout(1500) }).then((response) => response.ok, () => false);

// ---------------------------------------------------------------- resposta
const missingTable = await findMissingTable();
const state: State = {
  missingTable,
  running: await isRunning(),
  oldIds: missingTable ? 0 : await countOldIds(),
  migration11: missingTable ? "falta" : await migration11(),
  migration12: missingTable ? "falta" : await migration12(),
  migration13: missingTable ? "falta" : await migration13(),
  ...(await checkImages()),
  build: checkBuild(),
};

console.log("\nCONFERÊNCIA DA COLLECTORS (só leitura, nada foi mudado)\n");
for (const { ok, text } of describe(state)) console.log(`  ${ok ? "✓" : "✖"} ${text}`);
console.log(`  • O bot está ${state.running ? "ligado" : "desligado"} neste computador.`);

if (state.migration11 === "atual" && (await hasOldServers())) {
  console.log("  • Opcional: o banco ainda guarda de qual servidor do Discord vieram cartas antigas. O jogo não usa mais isso.\n    Para apagar (não tem volta), veja supabase/opcional/apagar-servidores-antigos.sql.");
}

const steps = nextSteps(state);
if (steps.length) {
  if (state.running && steps.some((step) => step.stopBot)) steps.unshift({ run: "Pare o bot (Ctrl+C na janela dele)", why: "Os próximos passos pedem o bot parado." });
  console.log("\nO QUE FALTA, NESTA ORDEM\n");
  steps.forEach(({ run, why }, index) => console.log(`  ${index + 1}. ${run}\n     ${why}`));
  console.log("\nDepois, rode npm run conferir de novo.\n");
} else {
  console.log("\nTUDO PRONTO\n");
  if (state.running) console.log("  O bot já está ligado. Se você mudou algo depois de ligar, pare e ligue de novo.");
  console.log("  Para testar sozinho, com pacotes livres:   npm run start:teste");
  if (state.testArt === "neutra") console.log("  Para o teste com artistas e colaboradores: npm run start:colaboradores");
  else if (state.testArt === "de teste") console.log("  Para o teste com artistas e colaboradores: npm run catalog:upload -- --neutras\n                                             e depois npm run start:colaboradores");
  console.log("");
}
process.exit(0);
