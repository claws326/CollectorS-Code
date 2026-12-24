import { ApplicationCommandOptionType, type AutocompleteInteraction, type ChatInputCommandInteraction, type User } from "discord.js";
import { searchTerm } from "../services/perfil-dados.js";
import { searchPlayers } from "../services/profile.js";
import { english } from "./i18n.js";

// De quem é o perfil: a pessoa escolhida em "usuario" (menção do Discord) ou o nome escrito em "nome"
// (nome de usuário, @usuário, apelido ou a menção colada). Usado no /perfil, /banner e /display.
// Pelo nome só aparecem perfis abertos, como na busca do site. A própria pessoa sempre se acha.

export type Target = { user: User; name: string };

/** Opções "usuario" e "nome" dos comandos de perfil. */
export function targetOptions(required: boolean) {
  return [
    {
      name: "nome",
      nameLocalizations: english("name"),
      description: required ? "Nome de usuário, @usuário ou apelido da pessoa" : "Ou procure pelo nome de usuário, @usuário ou apelido",
      descriptionLocalizations: english(required ? "The person's username, @username or nickname" : "Or search by username, @username or nickname"),
      type: ApplicationCommandOptionType.String,
      required,
      maxLength: 40,
      autocomplete: suggestTargets,
    } as const,
    {
      name: "usuario",
      nameLocalizations: english("user"),
      description: "Ou escolha a pessoa pela menção",
      descriptionLocalizations: english("Or pick the person by mention"),
      type: ApplicationCommandOptionType.User,
    } as const,
  ];
}

/** Sugestões do campo "nome": perfis abertos com esse nome (pelo menos 2 letras). */
export async function suggestTargets(interaction: AutocompleteInteraction) {
  const term = searchTerm(interaction.options.getFocused());
  if (term.length < 2) return [];
  try {
    const players = await searchPlayers(term);
    return players.slice(0, 25).map((player) => ({
      name: (player.username && player.username !== player.name ? `${player.name} (@${player.username})` : player.name).slice(0, 100),
      value: (player.username ?? player.name).slice(0, 100),
    }));
  } catch (error) {
    console.error("Erro nas sugestões de perfil:", error);
    return [];
  }
}

const memberName = (interaction: ChatInputCommandInteraction, user: User) => {
  const member = user.id === interaction.user.id ? interaction.member : interaction.options.getMember("usuario");
  return member && "displayName" in member ? member.displayName : user.displayName;
};

/**
 * A pessoa pedida. "missing" = não escolheu ninguém (e o comando exige); "nobody" = nenhum perfil aberto com esse nome.
 * Sem nada escrito e sem required, é a própria pessoa.
 */
export async function findTarget(interaction: ChatInputCommandInteraction, required: boolean): Promise<Target | "missing" | "nobody"> {
  const picked = interaction.options.getUser("usuario");
  if (picked) return { user: picked, name: memberName(interaction, picked) };
  const typed = interaction.options.getString("nome")?.trim();
  if (!typed) return required ? "missing" : { user: interaction.user, name: memberName(interaction, interaction.user) };

  // Menção colada (<@123>) ou o número da conta.
  const id = /^<@!?(\d{17,20})>$/.exec(typed)?.[1] ?? /^(\d{17,20})$/.exec(typed)?.[1];
  if (id) {
    const user = await interaction.client.users.fetch(id).catch(() => null);
    return user ? { user, name: memberName(interaction, user) } : "nobody";
  }

  const term = searchTerm(typed).toLowerCase();
  const self = interaction.user;
  if ([self.username, self.globalName, memberName(interaction, self)].some((name) => name?.toLowerCase() === term)) {
    return { user: self, name: memberName(interaction, self) };
  }
  if (term.length < 2) return "nobody";
  const players = await searchPlayers(term);
  const found =
    players.find((player) => player.username?.toLowerCase() === term) ??
    players.find((player) => player.name.toLowerCase() === term) ??
    (players.length === 1 ? players[0] : undefined);
  if (!found) return "nobody";
  const user = await interaction.client.users.fetch(found.id).catch(() => null);
  return user ? { user, name: found.name } : "nobody";
}
