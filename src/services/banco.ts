// O código novo pode subir antes da migração do banco (supabase/migrations/011_plataforma.sql).
// Enquanto ela não for rodada, o que depende dela fica desligado e o resto continua funcionando.

const missingCodes = new Set([
  "PGRST202", // função não existe
  "PGRST204", // coluna não existe (ao gravar)
  "PGRST205", // tabela não existe
  "42703", // coluna não existe (ao ler)
  "42P01", // tabela não existe
  "42883", // função não existe
]);

/** true = o erro é só porque a migração ainda não foi rodada. */
export function isMissing(error: unknown) {
  return missingCodes.has((error as { code?: string } | null)?.code ?? "");
}

/** Ação que precisa da migração 011. */
export class NotReadyError extends Error {
  constructor() {
    super("Falta rodar supabase/migrations/011_plataforma.sql no Supabase.");
    this.name = "NotReadyError";
  }
}
