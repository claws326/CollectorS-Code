// Gera "Sonaria Collector - Funcionalidades.pdf" (na raiz do projeto) a partir de
// docs/funcionalidades.html, usando o Chrome ou o Edge instalado, sem abrir janela.
//
//   npm run docs:pdf
//
// Para mudar o conteúdo, edite docs/funcionalidades.html e rode de novo.

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const source = join(root, "docs", "funcionalidades.html");
const output = join(root, "Sonaria Collector - Funcionalidades.pdf");

const candidates = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter((path): path is string => Boolean(path));

const browser = candidates.find((path) => existsSync(path));
if (!browser) {
  console.error("✖ Não achei o Chrome nem o Edge. Instale um deles ou defina CHROME_PATH com o caminho do executável.");
  process.exit(1);
}

const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date());
const html = readFileSync(source, "utf-8").replace("{{DATA}}", date);

const temp = mkdtempSync(join(tmpdir(), "sonaria-docs-"));
const page = join(temp, "funcionalidades.html");
writeFileSync(page, html);

try {
  execFileSync(
    browser,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-pdf-header-footer",
      `--user-data-dir=${join(temp, "perfil")}`,
      `--print-to-pdf=${output}`,
      pathToFileURL(page).href,
    ],
    { stdio: "ignore", timeout: 60_000 },
  );
} finally {
  rmSync(temp, { recursive: true, force: true });
}

if (!existsSync(output)) {
  console.error("✖ O navegador não gerou o PDF.");
  process.exit(1);
}
console.log(`📄 PDF gerado: ${output}`);
