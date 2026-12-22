import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { listBackups, readBackup, testFolder } from "../src/services/teste-fechado.js";
import { stop } from "./comum.js";
import { restoreSql } from "./copia-regras.js";

// npm run copia:banco                 usa a cópia mais nova da pasta dados-do-teste
// npm run copia:banco copia-....json  escolhe outra cópia
// Só para quando o Supabase se perdeu. Não mexe no banco: escreve um arquivo .sql para rodar no SQL Editor de um
// projeto novo e vazio. O bot não tem permissão de gravar direto nas tabelas, e o SQL grava tudo ou nada.
// Com o banco no ar, use npm run teste:restaurar.

const copies = listBackups();
if (!copies.length) stop("Não há nenhuma cópia na pasta dados-do-teste. Copie para lá o arquivo da pasta banco da cópia de segurança.");
const wanted = process.argv.slice(2).find((argument) => !argument.startsWith("--"));
const name = wanted ? basename(wanted) : copies.at(-1)!;
if (!copies.includes(name)) stop(`Não achei ${name}. Cópias que existem:\n  ${copies.join("\n  ")}`);

try {
  const backup = readBackup(name);
  const file = join(testFolder(), name.replace(/^copia-/, "devolver-").replace(/\.json$/, ".sql"));
  writeFileSync(file, restoreSql(backup, `copia_${randomBytes(6).toString("hex")}`));
  const count = (table: string) => backup.tabelas[table]?.length ?? 0;
  const expired = backup.apagarAte < new Date().toISOString().slice(0, 10);
  console.log(`
Cópia: ${name}, do banco ${backup.banco}
Tem ${count("user_cards")} linhas de cartas, de ${count("user_daily_pack")} pessoa(s), com perfil, álbuns, prêmios e histórico.
${expired ? "\n⚠ Esta cópia passou de 30 dias. Use só se não houver outra, e apague em seguida.\n" : ""}
✓ Arquivo pronto: ${file}

1. No projeto NOVO do Supabase, rode antes o supabase/schema.sql.
2. Cole o conteúdo deste arquivo no SQL Editor e rode. Se o banco já tiver dados, ele se recusa e não muda nada.
3. Apague este arquivo: ele tem dados de pessoas.

⚠ Quem apagou os dados depois desta cópia voltaria junto. Tire cada pessoa ANTES, com npm run teste:esquecer <ID do Discord>, e rode este comando de novo.
`);
} catch (error) {
  stop((error as Error).message);
}
