export type SqlValue = string | number | null | Uint8Array;
export interface Stmt { sql: string; params?: SqlValue[] }
export type Row = Record<string, SqlValue>;
export interface Db {
  readonly persistent: boolean;
  query<T extends Row = Row>(sql: string, params?: SqlValue[]): Promise<T[]>;
  exec(sql: string, params?: SqlValue[]): Promise<void>;
  tx(stmts: Stmt[]): Promise<void>; // todo o nada: BEGIN IMMEDIATE / COMMIT, ROLLBACK y relanza el error si algo falla
}
