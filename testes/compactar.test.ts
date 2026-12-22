import assert from "node:assert/strict";
import { test } from "node:test";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { compact, encodingFor } from "../src/web/compactar.js";

test("página compactada: usa só o que o navegador aceita, e o conteúdo volta igual", async () => {
  assert.equal(encodingFor("gzip, deflate, br, zstd"), "br");
  assert.equal(encodingFor("gzip;q=1.0, br;q=0"), "gzip");
  assert.equal(encodingFor("identity"), null);
  assert.equal(encodingFor(undefined), null);
  const text = "CollectorS · ação ".repeat(200);
  assert.equal(brotliDecompressSync(await compact(text, "br", 5)).toString(), text);
  assert.equal(gunzipSync(await compact(text, "gzip", 11)).toString(), text);
});
