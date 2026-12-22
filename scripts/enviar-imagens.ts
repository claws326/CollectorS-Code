// Monta as cartas (arte + moldura + máscara), envia ao Supabase Storage e
// grava catalog/gerado.json, que o bot lê ao iniciar.
// Uso: npm run catalog:upload   (depois, reinicie o bot)
//      npm run catalog:upload -- --neutras   (desenho simples no lugar da arte das cartas de teste)
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { parseCatalog, type ParsedCard, type RenderManifest } from "../src/services/catalog-schema.js";
import { frameHash, renderFramedCard } from "../src/services/frame.js";
import { hasFlag } from "./comum.js";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const bucket = process.env.SUPABASE_STORAGE_BUCKET || "cards";

if (!url || !key) {
  console.error("Preencha SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no .env.");
  process.exit(1);
}

const root = fileURLToPath(new URL("../", import.meta.url));
const imagesDir = join(root, "catalog", "images");
const previewsDir = join(root, "catalog", "previews");
const catalogFile = join(root, "catalog", "cards.json");
const manifestFile = join(root, "catalog", "gerado.json");
const renderedFolder = "cartas";

const contentTypes: Record<string, string> = {
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
};

const supabase = createClient(url, key, { auth: { persistSession: false } });
const storage = supabase.storage.from(bucket);
let failures = 0;

// O bucket é PRIVADO para proteger as artes dos artistas: ninguém acessa as imagens direto
// no Supabase. O bot e o site leem com a chave service_role e entregam as imagens eles mesmos.
async function ensureBucket() {
  const { data: buckets, error } = await supabase.storage.listBuckets();
  if (error) throw error;
  const existing = buckets.find((entry) => entry.name === bucket);
  if (!existing) {
    const { error: createError } = await supabase.storage.createBucket(bucket, { public: false });
    if (createError) throw createError;
    console.log(`🔒 Bucket "${bucket}" criado (privado).`);
  } else if (existing.public) {
    const { error: updateError } = await supabase.storage.updateBucket(bucket, { public: false });
    if (updateError) throw updateError;
    console.log(`🔒 Bucket "${bucket}" era público e foi trocado para privado.`);
  }
}

async function listFolder(folder: string) {
  const { data, error } = await storage.list(folder, { limit: 1000 });
  if (error) throw error;
  return new Set(data.filter((entry) => entry.id).map((entry) => (folder ? `${folder}/${entry.name}` : entry.name)));
}

/**
 * --neutras: as cartas de teste ("test": true) vão com um desenho simples no lugar da arte, para
 * mostrar o app a artistas sem usar imagem de ninguém. Os arquivos de catalog/images não mudam.
 */
const neutral = hasFlag("neutras");

function neutralArt(card: ParsedCard) {
  const hue = (card.number * 67) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="630" height="882">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},45%,28%)"/><stop offset="1" stop-color="hsl(${(hue + 50) % 360},50%,55%)"/></linearGradient></defs>
    <rect width="630" height="882" fill="url(#g)"/>
    <circle cx="315" cy="400" r="150" fill="none" stroke="#fff" stroke-opacity="0.55" stroke-width="10"/>
    <text x="315" y="432" text-anchor="middle" font-family="Segoe UI, DejaVu Sans, Arial, sans-serif" font-size="96" font-weight="700" fill="#fff">${card.number}</text>
    <text x="315" y="640" text-anchor="middle" font-family="Segoe UI, DejaVu Sans, Arial, sans-serif" font-size="34" fill="#fff">Imagem de teste</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** Lê o arquivo de catalog/images; se não existir, tenta baixar do bucket. */
async function readSource(path: string): Promise<Buffer | null> {
  const local = await readFile(join(imagesDir, path)).catch(() => null);
  if (local) return local;
  const { data } = await storage.download(path);
  return data ? Buffer.from(await data.arrayBuffer()) : null;
}

async function upload(path: string, body: Buffer, contentType: string) {
  const { error } = await storage.upload(path, body, { upsert: true, contentType, cacheControl: "86400" });
  if (error) {
    failures++;
    console.error(`  ✖ ${path}: ${error.message}`);
    return false;
  }
  return true;
}

function typeOf(path: string) {
  return contentTypes[extname(path).toLowerCase()] ?? "application/octet-stream";
}

async function processPlainCard(card: ParsedCard, rootFiles: Set<string>) {
  // Sem moldura: a imagem já é a carta pronta, envia como está.
  for (const path of [card.image, card.mask].filter((value): value is string => Boolean(value))) {
    const local = await readFile(join(imagesDir, path)).catch(() => null);
    if (local) {
      if (await upload(path, local, typeOf(path))) console.log(`✓ ${card.id}: ${path}`);
    } else if (!rootFiles.has(path)) {
      failures++;
      console.error(`✖ ${card.id}: ${path} não está em catalog/images nem no bucket.`);
    }
  }
}

async function processFramedCard(card: ParsedCard, renderedFiles: Set<string>, manifest: RenderManifest) {
  const useNeutral = neutral && card.test;
  const art = useNeutral ? await neutralArt(card) : await readSource(card.image);
  if (!art) {
    failures++;
    console.error(`✖ ${card.id}: arte "${card.image}" não encontrada em catalog/images.`);
    return;
  }

  let mask: Buffer | null = null;
  if (card.mask && !useNeutral) {
    mask = await readSource(card.mask);
    if (!mask) console.warn(`⚠ ${card.id}: máscara "${card.mask}" não encontrada; montando sem ela.`);
  }

  const hash = frameHash(card, art, mask);
  const imagePath = `${renderedFolder}/${card.id}-${hash}.png`;
  const maskPath = `${renderedFolder}/${card.id}-${hash}.mask.png`;

  if (renderedFiles.has(imagePath) && renderedFiles.has(maskPath)) {
    manifest.cards[card.id] = { image: imagePath, mask: maskPath, hash, ...(useNeutral && { neutral: true }) };
    console.log(`= ${card.id}: sem mudanças`);
    return;
  }

  const rendered = await renderFramedCard(card, art, mask);
  await writeFile(join(previewsDir, `${card.id}.png`), rendered.image);
  await writeFile(join(previewsDir, `${card.id}.mask.png`), rendered.mask);

  const ok =
    (await upload(imagePath, rendered.image, "image/png")) &&
    (await upload(maskPath, rendered.mask, "image/png"));
  if (ok) {
    manifest.cards[card.id] = { image: imagePath, mask: maskPath, hash, ...(useNeutral && { neutral: true }) };
    console.log(`✓ ${card.id}: carta montada (moldura ${card.frame})`);
  }
}

const { cards } = parseCatalog(JSON.parse(await readFile(catalogFile, "utf-8")), { includeTest: true });
await mkdir(previewsDir, { recursive: true });
await ensureBucket();

// O contrato com os artistas (cláusula 4.1) exige o crédito em cada post com a arte.
// Cartas de teste ("test": true) passam: elas não aparecem fora do modo de teste.
const uncredited = cards.filter((card) => card.active && !card.test && !card.artist);
if (uncredited.length) {
  console.error('✖ Nada foi enviado. Preencha "artist" (quem desenhou) em catalog/cards.json nestas cartas:');
  for (const card of uncredited) console.error(`  • ${card.name} (${card.id})`);
  process.exit(1);
}

const rootFiles = await listFolder("");
const renderedFiles = await listFolder(renderedFolder);
const manifest: RenderManifest = { cards: {} };

for (const card of cards) {
  if (neutral && card.test && card.frame === "nenhuma") {
    if (card.active) console.warn(`⚠ ${card.id}: carta sem moldura não aceita --neutras. Desligue ela ("active": false) antes de mostrar o app.`);
  } else if (card.frame === "nenhuma") await processPlainCard(card, rootFiles);
  else await processFramedCard(card, renderedFiles, manifest);
}

await writeFile(
  manifestFile,
  `${JSON.stringify({ _aviso: "Gerado por npm run catalog:upload. Não edite à mão.", ...manifest }, null, 2)}\n`,
);

// Apaga do bucket as versões antigas das cartas montadas.
const keep = new Set(Object.values(manifest.cards).flatMap((entry) => [entry.image, entry.mask]));
const stale = [...renderedFiles].filter((path) => !keep.has(path));
if (stale.length && !failures) {
  const { error } = await storage.remove(stale);
  if (error) console.warn(`⚠ Não consegui apagar versões antigas: ${error.message}`);
  else console.log(`🧹 ${stale.length} arquivo(s) de versões antigas removido(s) do bucket.`);
}

console.log(`\nPrévias das cartas montadas em catalog/previews/.`);
if (failures) {
  console.error(`✖ ${failures} problema(s). Corrija e rode de novo.`);
  process.exitCode = 1;
} else {
  console.log(`Tudo certo: ${cards.length} cartas prontas. Reinicie o bot para usar as novas imagens.`);
}
