import assert from "node:assert/strict";
import { test } from "node:test";
import { describe, nextSteps, type State } from "../scripts/passos.js";

const ready: State = { running: false, missingTable: null, oldIds: 0, migration11: "atual", bucket: "privado", missingImages: [], testArt: "de teste", build: "atual" };
const runs = (state: Partial<State>) => nextSteps({ ...ready, ...state }).map((step) => step.run);

test("conferir: tudo em dia não pede nada", () => {
  assert.deepEqual(runs({}), []);
  assert.ok(describe(ready).every((line) => line.ok));
});

test("conferir: banco antigo pede 010, 011 e build, nesta ordem", () => {
  const steps = runs({ oldIds: 3, migration11: "falta", build: "antiga" });
  assert.equal(steps.length, 3);
  assert.match(steps[0]!, /010/);
  assert.match(steps[1]!, /011/);
  assert.equal(steps[2], "npm run build");
});

test("conferir: imagens não trocam a arte neutra pela de teste", () => {
  assert.deepEqual(runs({ missingImages: ["A"], testArt: "neutra" }), ["npm run catalog:upload -- --neutras"]);
  assert.deepEqual(runs({ missingImages: ["A"] }), ["npm run catalog:upload"]);
  assert.deepEqual(runs({ bucket: "publico" }), ["npm run catalog:upload"]);
});

test("conferir: banco vazio pede o schema", () => {
  assert.match(runs({ missingTable: "user_cards" })[0]!, /schema\.sql/);
  assert.match(runs({ missingTable: "user_profiles" })[0]!, /008/);
});
