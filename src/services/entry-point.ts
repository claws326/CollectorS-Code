import {
  ApplicationCommandManager,
  ApplicationCommandType,
  EntryPointCommandHandlerType,
  type ApplicationCommandDataResolvable,
} from "discord.js";

/**
 * Ao ativar Activities no Developer Portal, o Discord cria um comando global do
 * tipo "Primary Entry Point" (o botão "Iniciar" da Activity). O Constatic
 * registra os comandos globais com uma substituição em massa, e o Discord recusa
 * substituições que apaguem esse comando (erro 50240).
 *
 * Este ajuste mantém o Entry Point existente sempre que os comandos globais são
 * registrados. Os comandos de servidor (GUILD_ID) não são afetados.
 */
const originalSet = ApplicationCommandManager.prototype.set;

ApplicationCommandManager.prototype.set = async function patchedSet(
  this: ApplicationCommandManager,
  commands: readonly ApplicationCommandDataResolvable[],
  guildId?: string,
) {
  const isGuildManager = "guild" in this && Boolean((this as { guild?: unknown }).guild);
  if (guildId || isGuildManager) {
    return originalSet.call(this, commands, guildId as never);
  }

  const hasEntryPoint = commands.some(
    (command) => "type" in command && command.type === ApplicationCommandType.PrimaryEntryPoint,
  );

  if (!hasEntryPoint) {
    const existing = await this.fetch().catch(() => null);
    const entryPoint = existing?.find((command) => command.type === ApplicationCommandType.PrimaryEntryPoint);

    if (entryPoint) {
      commands = [
        ...commands,
        {
          name: entryPoint.name,
          description: entryPoint.description,
          type: ApplicationCommandType.PrimaryEntryPoint,
          handler: entryPoint.handler ?? EntryPointCommandHandlerType.DiscordLaunchActivity,
          contexts: entryPoint.contexts ?? undefined,
          integrationTypes: entryPoint.integrationTypes ?? undefined,
        },
      ];
    }
  }

  return originalSet.call(this, commands, guildId as never);
} as typeof originalSet;
