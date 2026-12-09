import { TABLES, parseHlc, type TableName } from '@babylog/schema';

export type Fields = Record<string, unknown>;

/** PLAN.md §5.1 wire row. `cols` holds every column except the sync ones. */
export interface WireRow {
  table: string;
  id: string;
  hlc: string;
  device_id: string;
  deleted: boolean;
  cols: Fields;
  server_seq?: number;
}

export interface ExportFile {
  format: 'babylog-export';
  version: 1;
  exported_at: number;
  household_id: string;
  rows: WireRow[];
}

const SYNC_KEYS = ['id', 'household_id', 'hlc', 'device_id', 'deleted', 'server_seq'];

/** Typed local row -> wire row. `server_seq` only when `withSeq` (export). */
export function toWire(table: TableName, row: Fields, withSeq = false): WireRow {
  const cols = Object.fromEntries(Object.entries(row).filter(([k]) => !SYNC_KEYS.includes(k)));
  const w: WireRow = {
    table, id: row.id as string, hlc: row.hlc as string, device_id: row.device_id as string,
    deleted: row.deleted as boolean, cols
  };
  if (withSeq && typeof row.server_seq === 'number') w.server_seq = row.server_seq;
  return w;
}

/** Wire row -> validated typed row for `householdId`; null (with a warning) if invalid or unknown table. */
export function fromWire(w: unknown, householdId: string): { table: TableName; row: Fields } | null {
  const r = w as Partial<WireRow> | null;
  const table = r?.table;
  if (
    !r || typeof table !== 'string' || !Object.hasOwn(TABLES, table) || typeof r.id !== 'string' ||
    typeof r.hlc !== 'string' || typeof r.device_id !== 'string' || typeof r.deleted !== 'boolean' ||
    !r.cols || typeof r.cols !== 'object' || Array.isArray(r.cols)
  ) {
    console.warn('sync: dropping malformed wire row', table);
    return null;
  }
  try {
    parseHlc(r.hlc);
    const row = TABLES[table as TableName].parse({
      ...r.cols, id: r.id, household_id: householdId, hlc: r.hlc, device_id: r.device_id,
      deleted: r.deleted, server_seq: typeof r.server_seq === 'number' ? r.server_seq : null
    }) as Fields;
    return { table: table as TableName, row };
  } catch (e) {
    console.warn('sync: dropping invalid wire row', table, r.id, e);
    return null;
  }
}
