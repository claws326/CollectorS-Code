import { forgetPerson } from "../src/services/teste-fechado.js";
import { stop } from "./comum.js";

// npm run teste:esquecer -- <ID do Discord>
// Tira a pessoa da lista de participantes e das cópias de segurança deste computador.
// O botão "Apagar meus dados" já faz isso quando o bot roda neste mesmo computador.

const userId = process.argv[2] ?? "";
if (!/^\d{1,20}$/.test(userId)) stop("Diga o ID do Discord da pessoa (só números).");
const files = forgetPerson(userId);
console.log(files ? `✓ Pessoa retirada de ${files} arquivo(s).` : "Essa pessoa não estava em nenhum arquivo.");
