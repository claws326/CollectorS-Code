import { supabase } from "../src/services/supabase.js";
import { tables } from "./copia-regras.js";

export type Row = Record<string, unknown>;

/** A tabela ainda não existe no banco (falta rodar uma migração). */
export class MissingTable extends Error {
  constructor(table: string) {
    super(`a tabela ${table} não existe no banco`);
  }
}

/** Lê uma tabela inteira, em partes de 1000 linhas. */
export async function readAll(table: string) {
  const rows: Row[] = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    let query = supabase.from(table).select("*");
    for (const key of tables[table]!) query = query.order(key);
    const { data, error } = await query.range(from, from + size - 1);
    if (error?.code === "42P01" || error?.code === "PGRST205") throw new MissingTable(table);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data as Row[]));
    if (data.length < size) return rows;
  }
}
