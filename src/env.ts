import { validateEnv } from "@constatic/base";
import { z } from "zod";

const optionalString = z
  .string()
  .optional()
  .transform((value) => (value?.trim() ? value.trim() : undefined));

export const env = await validateEnv(
  z
    .object({
      BOT_TOKEN: z.string().min(1, "BOT_TOKEN é obrigatório."),
      GUILD_ID: optionalString.pipe(z.string().regex(/^\d{1,20}$/).optional()),

      // Usados pela Activity e pela página web (login com Discord).
      DISCORD_CLIENT_ID: z
        .string()
        .regex(/^\d{1,20}$/, "DISCORD_CLIENT_ID deve ser o Application ID."),
      DISCORD_CLIENT_SECRET: z
        .string()
        .min(1, "DISCORD_CLIENT_SECRET é obrigatório para o login da Activity."),

      SUPABASE_URL: z.string().url("SUPABASE_URL deve ser uma URL válida."),
      SUPABASE_SERVICE_ROLE_KEY: z
        .string()
        .min(1, "SUPABASE_SERVICE_ROLE_KEY é obrigatória."),
      SUPABASE_STORAGE_BUCKET: z.string().min(1).default("cards"),

      PACK_TIME_ZONE: z.string().min(1).default("America/Sao_Paulo"),

      // Servidor HTTP da página web / Activity.
      PORT: z.coerce.number().int().min(1).max(65535).default(3000),
      // URL pública (https) do servidor. Necessária só para o login fora do Discord.
      PUBLIC_URL: optionalString.pipe(z.string().url().optional()),
    })
    .passthrough(),
);
