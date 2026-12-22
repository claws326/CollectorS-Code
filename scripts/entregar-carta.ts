import { grantCard, revokeCard } from "../src/services/cartas-especiais.js";
import { deleteParticipants, readParticipants } from "../src/services/teste-fechado.js";
import { confirmTyping, readCatalog, stop } from "./comum.js";

// npm run carta:entregar -- <carta> <ID do Discord>   entrega a uma pessoa
// npm run carta:entregar -- <carta,carta> --lista     entrega a todos da lista de participantes
// npm run carta:desfazer -- <carta> <ID do Discord>   desfaz uma entrega
// Junto com a carta vão (e saem) a moldura "Primeiro Teste" e o título "Do primeiro teste".
// Com --so-carta, vai só a carta: use para cartas especiais que não são do primeiro teste.
// Só cartas com "special": true no catalog/cards.json.

const undo = process.argv.includes("--desfazer");
const useList = process.argv.includes("--lista");
const withTestReward = !process.argv.includes("--so-carta");
const [codes, userId] = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));

const catalog = readCatalog();
const cards = (codes ?? "").split(",").filter(Boolean).map((code) => {
  const card = catalog.cards.find((entry) => entry.id === code);
  if (!card) stop(`Não existe carta com o código "${code}".`);
  if (!card.special) stop(`"${card.name}" não é uma carta especial. Só cartas com "special": true são entregues à mão.`);
  if (!card.active) stop(`"${card.name}" está desligada no catálogo ("active": false).`);
  if (card.test && !undo) console.warn(`⚠ "${card.name}" está marcada como teste: só aparece com start:teste ou start:colaboradores.`);
  return card;
});
if (!cards.length) stop("Diga o código da carta. Exemplo: npm run carta:entregar -- carta-101 123456789012345678");
if (undo && useList) stop("Desfaça uma pessoa por vez.");
if (!useList && !/^\d{1,20}$/.test(userId ?? "")) stop("Diga o ID do Discord da pessoa (só números), ou use --lista.");

const people = useList ? readParticipants() : [userId!];
if (!people.length) stop("A lista de participantes está vazia.");

console.log(`\n${undo ? "Tirar" : "Entregar"}: ${cards.map((card) => `${card.name} (${card.id})`).join(", ")}${withTestReward ? ", mais a moldura e o título do primeiro teste" : ""}`);
console.log(`${undo ? "De" : "Para"}: ${people.length === 1 ? people[0] : `${people.length} pessoas da lista`}\n`);
if (!(await confirmTyping(undo ? "TIRAR" : "ENTREGAR"))) stop("Cancelado. Nada foi mudado.");

let missing = 0;
for (const person of people) {
  for (const card of cards) {
    if (undo) {
      console.log((await revokeCard(person, card.id, withTestReward)) ? `✓ ${person}: ${card.name} retirada` : `= ${person}: não tinha ${card.name}`);
      continue;
    }
    const result = await grantCard(person, card.id, withTestReward).catch((error: Error) => stop(error.message));
    if (result === "nunca-entrou") missing++;
    console.log(
      {
        entregue: `✓ ${person}: recebeu ${card.name}`,
        "ja-tinha": `= ${person}: já tinha ${card.name}`,
        "nunca-entrou": `✖ ${person}: nunca abriu um pacote na CollectorS. Peça para a pessoa abrir um e rode de novo.`,
      }[result],
    );
  }
}

if (useList && !missing) {
  deleteParticipants();
  console.log("\nTodos receberam. A lista de participantes foi apagada.");
} else if (useList) {
  console.log("\nA lista de participantes continua guardada, porque alguém ainda não recebeu.");
}
process.exit(0);
