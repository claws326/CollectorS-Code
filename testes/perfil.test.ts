import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultLook } from "../src/services/pecas.js";
import { bioMax, nameMatches, parseBio, readStored, searchTerm, toStored } from "../src/services/perfil-dados.js";

test("descrição: uma linha, sem caracteres invisíveis, até 100 caracteres", () => {
  assert.equal(parseBio("  Oi\n\ntudo   bem?  "), "Oi tudo bem?");
  assert.equal(parseBio(""), null);
  assert.equal(parseBio(null), null);
  // Caracteres que invertem a direção do texto saem; o que junta emojis fica.
  assert.equal(parseBio("abc‮def"), "abc def");
  assert.equal(parseBio("👩‍👩‍👧"), "👩‍👩‍👧");
  assert.equal(parseBio("😀".repeat(bioMax)), "😀".repeat(bioMax));
  assert.throws(() => parseBio("a".repeat(bioMax + 1)));
  assert.throws(() => parseBio(42));
});

test("perfil: fundo da página e descrição vão e voltam da coluna look", () => {
  const stored = toStored({ look: { ...defaultLook, forma: "quadrado" }, pageBackground: "preset:aurora", bio: "Olá!" });
  assert.deepEqual(readStored(stored), { look: { ...defaultLook, forma: "quadrado" }, pageBackground: "preset:aurora", bio: "Olá!" });
  // Valor que não existe mais volta ao padrão, sem erro.
  assert.deepEqual(readStored({ "fundo-pagina": "preset:nao-existe", descricao: 7 }), { look: defaultLook, pageBackground: null, bio: null });
});

test("busca: aceita nome, @usuário e menção", () => {
  assert.equal(searchTerm("  @fulano "), "fulano");
  assert.equal(searchTerm("@@fulano"), "fulano");
  assert.equal(searchTerm("<@123456789012345678>"), "123456789012345678");
  assert.equal(searchTerm("Fulano de Tal"), "Fulano de Tal");
});

test("busca: acha a própria pessoa pelo nome do Discord", () => {
  assert.ok(nameMatches("@Fula", ["fulano", null]));
  assert.ok(nameMatches("de tal", [null, "Fulano de Tal"]));
  assert.ok(!nameMatches("f", ["fulano"]));
  assert.ok(!nameMatches("beltrano", ["fulano", "Fulano de Tal", undefined]));
});
