import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { deleteParticipants, expiredBackups, forgetPerson, isSyncedFolder, parseConfig, readConfig, readParticipants, saveBackup } from "../src/services/teste-fechado.js";

test("teste fechado: configuração vazia vale, e as datas são conferidas", () => {
  assert.equal(parseConfig({}).inicio, null);
  assert.equal(parseConfig({ inicio: "2027-01-10", fim: "2027-02-07" }).fim, "2027-02-07");
  assert.throws(() => parseConfig({ inicio: "2027-02-30" }), /data que existe/);
  assert.throws(() => parseConfig({ inicio: "2027-02-10", fim: "2027-02-01" }), /antes da data de início/);
  assert.throws(() => parseConfig({ "contas-da-equipe": ["pedro"] }), /só números/);
});

test("teste fechado: quem pede para sair some da lista e das cópias", () => {
  const folder = mkdtempSync(join(tmpdir(), "teste-fechado-"));
  process.env.DADOS_DO_TESTE = folder;
  assert.deepEqual(readParticipants(), []);
  assert.equal(readConfig().fim, null);
  writeFileSync(join(folder, "participantes.json"), JSON.stringify({ aceitaram: ["10", "20", "10"] }));
  assert.deepEqual(readParticipants(), ["10", "20"]);
  const { path, deleteBy } = saveBackup("banco", { user_cards: [{ user_id: "10" }, { user_id: "20" }], user_seen: [] }, new Date("2027-01-01T12:00:00Z"));
  assert.equal(deleteBy, "2027-01-31");

  assert.deepEqual(forgetPerson("10"), { changed: 2, failed: [] });
  assert.deepEqual(forgetPerson("10"), { changed: 0, failed: [] });
  assert.deepEqual(readParticipants(), ["20"]);
  assert.ok(!readFileSync(path, "utf-8").includes('"10"'));
  assert.ok(readFileSync(path, "utf-8").includes('"20"'));

  // Lista com erro de digitação não impede a limpeza das cópias.
  writeFileSync(join(folder, "participantes.json"), '{ "aceitaram": ["20" ');
  assert.deepEqual(forgetPerson("20"), { changed: 1, failed: [join(folder, "participantes.json")] });
  assert.ok(!readFileSync(path, "utf-8").includes('"20"'));

  assert.deepEqual(expiredBackups("2027-01-31"), []);
  assert.deepEqual(expiredBackups("2027-02-01"), [path]);
  deleteParticipants();
  assert.ok(!existsSync(join(folder, "participantes.json")));
  delete process.env.DADOS_DO_TESTE;
});

test("pasta sincronizada é recusada", () => {
  assert.ok(isSyncedFolder("C:\\Users\\x\\OneDrive\\projeto"));
  assert.ok(!isSyncedFolder("C:\\CollectorS\\Plataform\\dados-do-teste"));
});
