// Gera cartas de exemplo (arte + máscara holográfica) em catalog/images.
// Uso: npm run catalog:examples
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const outDir = fileURLToPath(new URL("../catalog/images/", import.meta.url));
const W = 630;
const H = 882;

type Example = {
  id: string;
  name: string;
  rarity: string;
  color: string;
  sky: [string, string];
  motif: "chama" | "onda" | "folha" | "raio" | "eclipse" | "aurora";
  holo: boolean;
};

const examples: Example[] = [
  { id: "exemplo-brasa", name: "Brasa", rarity: "◆ Comum", color: "#9aa4b2", sky: ["#3b0d0d", "#ff7a3d"], motif: "chama", holo: false },
  { id: "exemplo-mare", name: "Maré", rarity: "◆ Comum", color: "#9aa4b2", sky: ["#06213b", "#2fa8d8"], motif: "onda", holo: false },
  { id: "exemplo-folha", name: "Folha", rarity: "◆◆ Incomum", color: "#4fc38a", sky: ["#0b2a17", "#7fd37a"], motif: "folha", holo: false },
  { id: "exemplo-trovao", name: "Trovão", rarity: "◆◆◆ Rara", color: "#4aa3ff", sky: ["#0d1030", "#5a62d8"], motif: "raio", holo: true },
  { id: "exemplo-eclipse", name: "Eclipse", rarity: "★ Épica", color: "#b46cff", sky: ["#12051f", "#6b2a9c"], motif: "eclipse", holo: true },
  { id: "exemplo-aurora", name: "Aurora", rarity: "★★ Lendária", color: "#ffb547", sky: ["#04131c", "#1d6b6b"], motif: "aurora", holo: true },
];

function motifSvg(motif: Example["motif"], fill: string) {
  switch (motif) {
    case "chama":
      return `<path d="M315 190 C380 280 430 330 400 420 C380 480 340 500 315 500 C270 500 225 470 220 410 C215 350 260 330 270 270 C290 300 300 320 315 330 C320 280 310 240 315 190Z" fill="${fill}"/>`;
    case "onda":
      return `<path d="M110 400 C170 330 230 330 280 380 C330 430 390 430 440 360 C470 320 510 320 520 340 L520 520 L110 520Z" fill="${fill}"/>`;
    case "folha":
      return `<path d="M315 180 C430 250 440 420 315 510 C190 420 200 250 315 180Z" fill="${fill}"/><path d="M315 200 L315 500" stroke="#0b2a17" stroke-width="6"/>`;
    case "raio":
      return `<path d="M350 170 L240 360 L310 360 L270 520 L400 300 L325 300 L370 170Z" fill="${fill}"/>`;
    case "eclipse":
      return `<circle cx="315" cy="345" r="135" fill="${fill}"/><circle cx="355" cy="320" r="125" fill="#12051f"/>`;
    case "aurora":
      return `<path d="M100 300 C200 200 300 380 400 260 C460 190 520 240 530 260 L530 330 C460 290 420 400 320 410 C220 420 170 330 100 380Z" fill="${fill}" opacity="0.9"/><circle cx="430" cy="210" r="28" fill="#fff6d8"/>`;
  }
}

function cardSvg(example: Example) {
  const [skyTop, skyBottom] = example.sky;
  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${skyTop}"/>
      <stop offset="1" stop-color="${skyBottom}"/>
    </linearGradient>
    <linearGradient id="frame" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${example.color}"/>
      <stop offset="1" stop-color="#1b1d2a"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" rx="34" fill="url(#frame)"/>
  <rect x="22" y="22" width="${W - 44}" height="${H - 44}" rx="22" fill="#141625"/>
  <text x="50" y="86" font-family="Segoe UI, DejaVu Sans, Arial, sans-serif" font-size="42" font-weight="700" fill="#f4f1ff">${example.name}</text>
  <text x="${W - 50}" y="86" text-anchor="end" font-family="Segoe UI, DejaVu Sans, Arial, sans-serif" font-size="24" fill="${example.color}">${example.rarity}</text>
  <rect x="50" y="116" width="${W - 100}" height="460" rx="14" fill="url(#sky)"/>
  ${Array.from({ length: 26 }, (_, index) => `<circle cx="${70 + ((index * 97) % 490)}" cy="${135 + ((index * 61) % 200)}" r="${1 + (index % 3)}" fill="#ffffff" opacity="0.6"/>`).join("")}
  ${motifSvg(example.motif, example.color)}
  <rect x="50" y="600" width="${W - 100}" height="200" rx="14" fill="#1d2034"/>
  <text x="74" y="650" font-family="Segoe UI, DejaVu Sans, Arial, sans-serif" font-size="24" fill="#c9c6dd">Carta de exemplo do</text>
  <text x="74" y="684" font-family="Segoe UI, DejaVu Sans, Arial, sans-serif" font-size="24" fill="#c9c6dd">Sonaria Collector.</text>
  <text x="74" y="760" font-family="Segoe UI, DejaVu Sans, Arial, sans-serif" font-size="20" fill="#7d7a96">Substitua pelas suas artes.</text>
  <text x="${W / 2}" y="${H - 44}" text-anchor="middle" font-family="Segoe UI, DejaVu Sans, Arial, sans-serif" font-size="18" fill="#7d7a96">SONARIA COLLECTOR · ${example.id}</text>
</svg>`;
}

// Máscara: branco brilha, preto não. Aqui o holo fica na moldura e no céu, nunca no texto.
function maskSvg(example: Example) {
  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#000"/>
  <rect width="${W}" height="${H}" rx="34" fill="#fff"/>
  <rect x="22" y="22" width="${W - 44}" height="${H - 44}" rx="22" fill="#000"/>
  <rect x="50" y="116" width="${W - 100}" height="460" rx="14" fill="#bdbdbd"/>
  ${motifSvg(example.motif, "#000")}
  <rect x="50" y="600" width="${W - 100}" height="200" rx="14" fill="#262626"/>
</svg>`;
}

await mkdir(outDir, { recursive: true });

for (const example of examples) {
  await sharp(Buffer.from(cardSvg(example))).png().toFile(`${outDir}${example.id}.png`);
  if (example.holo) {
    await sharp(Buffer.from(maskSvg(example))).greyscale().png().toFile(`${outDir}${example.id}.mask.png`);
  }
  console.log(`✓ ${example.id}`);
}

console.log(`\nImagens geradas em ${outDir}`);
