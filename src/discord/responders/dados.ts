import { ResponderType } from "@constatic/base";
import { NotReadyError } from "../../services/banco.js";
import { deleteUserData } from "../../services/dados.js";
import { deleteDataButtonId, keepDataButtonId } from "../commands/apagar-dados.js";
import { langOf, texts } from "../i18n.js";
import { createResponder } from "../index.js";

// A mensagem com os botões só aparece para quem usou /apagar-dados, e cada clique
// apaga os dados de quem clicou.
createResponder({
  customId: deleteDataButtonId,
  types: [ResponderType.Button],
  async run(interaction) {
    const t = texts(langOf(interaction));
    await interaction.deferUpdate();
    let content = t.deleteDone;
    try {
      await deleteUserData(interaction.user.id);
    } catch (error) {
      console.error("Erro ao apagar dados:", error);
      content = error instanceof NotReadyError ? t.notReady : t.deleteError;
    }
    await interaction.editReply({ content, components: [] });
  },
});

createResponder({
  customId: keepDataButtonId,
  types: [ResponderType.Button],
  async run(interaction) {
    await interaction.update({ content: texts(langOf(interaction)).deleteKept, components: [] });
  },
});
