import { ResponderType } from "@constatic/base";
import { MessageFlags, type ButtonInteraction } from "discord.js";
import { langOf, texts } from "../i18n.js";
import { createResponder } from "../index.js";
import { bannerMessage, collectionMessage, displayMessage, packMessage, profileMessage } from "../telas.js";

// 📣 "Mostrar no canal": publica o próprio perfil, banner, Display, coleção ou pacote só desta vez. O perfil continua fechado.
// O botão só existe na resposta particular, então quem clica é sempre a dona.
async function publish(
  interaction: ButtonInteraction,
  build: () => Promise<Awaited<ReturnType<typeof profileMessage | typeof bannerMessage | typeof displayMessage | typeof collectionMessage | typeof packMessage>>>,
) {
  await interaction.deferReply();
  try {
    await interaction.editReply(await build());
  } catch (error) {
    console.error("Erro ao mostrar no canal:", error);
    await interaction.deleteReply().catch(() => null);
    await interaction.followUp({ content: texts(langOf(interaction)).genericError, flags: MessageFlags.Ephemeral }).catch(() => null);
  }
}

createResponder({
  customId: "mostrar/perfil",
  types: [ResponderType.Button],
  async run(interaction) {
    const { member, user } = interaction;
    const name = member && "displayName" in member ? member.displayName : user.displayName;
    await publish(interaction, () => profileMessage(langOf(interaction), user, name, false));
  },
});

// No canal, o Display mostra só as cartas que qualquer pessoa pode ter (sem as especiais).
for (const [customId, build] of [
  ["mostrar/banner", bannerMessage],
  ["mostrar/display", displayMessage],
] as const) {
  createResponder({
    customId,
    types: [ResponderType.Button],
    async run(interaction) {
      const { member, user } = interaction;
      const name = member && "displayName" in member ? member.displayName : user.displayName;
      await publish(interaction, () => build(langOf(interaction), user, name, false));
    },
  });
}

createResponder({
  customId: "mostrar/pacote",
  types: [ResponderType.Button],
  async run(interaction) {
    await publish(interaction, () => packMessage(langOf(interaction), interaction.user, interaction.message));
  },
});

createResponder({
  customId: "mostrar/colecao/:page",
  types: [ResponderType.Button],
  async run(interaction, { page }) {
    await publish(interaction, () => collectionMessage(langOf(interaction), interaction.user, Math.max(1, Number(page) || 1), false));
  },
});
