import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { copyName, folderProblem, isSecretFile, oldCopies, secretValues, tables } from "../scripts/copia-regras.js";

const root = fileURLToPath(new URL("..", import.meta.url));

test("cópia: leva todas as tabelas do schema.sql", () => {
  const sql = readFileSync(join(root, "supabase/schema.sql"), "utf-8");
  const names = [...sql.matchAll(/create table if not exists public\.(\w+)/g)].map((match) => match[1]);
  assert.deepEqual([...new Set(names)].sort(), Object.keys(tables).sort());
});

test("cópia: recusa pasta do projeto, da nuvem, solta ou que não existe", () => {
  const folder = mkdtempSync(join(tmpdir(), "copia-"));
  assert.equal(folderProblem(folder, root), null);
  assert.match(folderProblem(join(root, "docs"), root)!, /dentro do projeto/);
  assert.match(folderProblem(root, root)!, /dentro do projeto/);
  assert.match(folderProblem(join(folder, "OneDrive"), root)!, /nuvem/);
  assert.match(folderProblem("copias", root)!, /caminho completo/);
  assert.match(folderProblem(join(folder, "nada"), root)!, /Não achei/);
});

test("cópia: o .env e as chaves ficam de fora", () => {
  for (const path of [".env", "web/.env", "web\\.env", ".env.local"]) assert.ok(isSecretFile(path), path);
  for (const path of [".env.example", "src/env.ts", "docs/x.environment"]) assert.ok(!isSecretFile(path), path);
  assert.deepEqual(secretValues({ BOT_TOKEN: "abcdefghij", PORT: "3000", SUPABASE_SERVICE_ROLE_KEY: "segredo-longo", GUILD_ID: "123456789" }), ["abcdefghij", "segredo-longo"]);
});

test("cópia: aponta só as que passaram de 30 dias", () => {
  const now = new Date(2027, 1, 10, 12);
  assert.equal(copyName(now), "collectors-2027-02-10-120000.tar.gz");
  assert.deepEqual(oldCopies(["collectors-2027-01-09-080000.tar.gz", "collectors-2027-01-12-080000.tar.gz", "fotos.zip"], now), ["collectors-2027-01-09-080000.tar.gz"]);
});
