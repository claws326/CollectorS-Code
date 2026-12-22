import { env } from "../src/env.js";
import { resetCollections } from "../src/services/cartas-especiais.js";
import { supabase } from "../src/services/supabase.js";
import { backupDays, expiredBackups, isSyncedFolder, readParticipants, saveBackup, saveReport, testFolder } from "../src/services/teste-fechado.js";
import { buildReport } from "./relatorio.js";
import { confirmTyping, readCatalog, stop } from "./comum.js";

// npm run teste:zerar              só mostra o que seria apagado
// npm run teste:zerar -- --apagar  faz a cópia, pede a confirmação digitada e zera
// Rode com o bot parado. As cartas especiais já entregues ficam.

const tables: Record<string, string[]> = {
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

async function readAll(table: string, keys: string[]) {
  const rows: Record<string, unknown>[] = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    let query = supabase.from(table).select("*");
    for (const key of keys) query = query.order(key);
    const { data, error } = await query.range(from, from + size - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data as Record<string, unknown>[]));
    if (data.length < size) return rows;
  }
}

const keep = readCatalog().cards.filter((card) => card.special).map((card) => card.id);
const environment = new URL(env.SUPABASE_URL).hostname.split(".")[0]!;
const counts = await resetCollections({ keep, apply: false, expectedCards: null }).catch((error: Error) => stop(error.message));

console.log(`
Banco: ${environment}
Seriam apagados:
  Cartas:            ${counts.cards}, de ${counts.people} pessoa(s)
  Pontos:            ${counts.points}
  Pacotes guardados: ${counts.packs}
  Prêmios:           ${counts.rewards}
  E também: carta escolhida, favoritos dessas cartas, cartas do mostruário e todo o histórico de uso.

Ficam: perfil aberto ou fechado, banner, foto, arrumação dos álbuns e cartas especiais.
Cada pessoa que já jogou volta a ter 1 pacote.
`);
for (const path of expiredBackups()) console.log(`⚠ Passou do prazo, apague este arquivo: ${path}`);

if (!process.argv.includes("--apagar")) {
  console.log("Nada foi mudado. Para apagar: npm run teste:zerar -- --apagar");
  process.exit(0);
}

if (isSyncedFolder(testFolder())) stop(`A pasta ${testFolder()} parece ser copiada para a nuvem. Mova o projeto para uma pasta comum antes.`);
const participants = readParticipants();
if (!participants.length) {
  stop(`Falta a lista de quem participou e aceitou a recompensa. Crie ${testFolder()}participantes.json assim: { "aceitaram": ["ID do Discord", "ID do Discord"] }`);
}
console.log(`Lista de participantes: ${participants.length} pessoa(s).`);
// As métricas somem junto com os dados: o relatório fica guardado antes.
const report = await buildReport().catch((error: Error) => stop(`Não consegui gerar o relatório. Nada foi mudado. (${error.message})`));
console.log(`Relatório das métricas guardado em: ${saveReport(report)}`);
console.log("Pare o bot antes de continuar.\n");
if (!(await confirmTyping(`ZERAR ${environment}`))) stop("A confirmação não bate. Nada foi mudado.");

// A cópia vem antes: se ela falhar, nada é apagado.
const saved: Record<string, Record<string, unknown>[]> = {};
try {
  for (const [table, keys] of Object.entries(tables)) saved[table] = await readAll(table, keys);
} catch (error) {
  stop(`Não consegui copiar os dados. Nada foi mudado. (${(error as Error).message})`);
}
let backup: ReturnType<typeof saveBackup>;
try {
  backup = saveBackup(environment, saved);
} catch (error) {
  stop(`Não consegui gravar a cópia. Nada foi mudado. (${(error as Error).message})`);
}
console.log(`Cópia feita: ${backup.path}`);

const kept = new Set(keep);
const expectedCards = saved.user_cards!.filter((row) => !kept.has(row.card_id as string)).reduce((sum, row) => sum + (row.card_count as number), 0);
try {
  await resetCollections({ keep, apply: true, expectedCards });
} catch (error) {
  const message = (error as Error).message;
  stop(message.includes("DATA_CHANGED") ? "Alguém ganhou carta depois da cópia. Nada foi mudado. Pare o bot e rode de novo." : `Nada foi mudado. (${message})`);
}
const [year, month, date] = backup.deleteBy.split("-");
console.log(`
✓ Coleções zeradas.
⚠ A cópia tem dados de pessoas. Apague o arquivo até ${date}/${month}/${year} (${backupDays} dias).
Para voltar atrás: npm run teste:restaurar
Próximo passo: npm run carta:entregar -- <código da carta> --lista`);
process.exit(0);
