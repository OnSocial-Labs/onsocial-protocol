import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '../../../..');
export const INDEXER_SCHEMA_DIR = path.join(
  repoRoot,
  'indexers',
  'chain-index'
);

const RELATION_REGEX =
  /CREATE\s+(?:OR\s+REPLACE\s+)?(?:(?:MATERIALIZED\s+)?VIEW|TABLE)(?:\s+IF\s+NOT\s+EXISTS)?\s+([a-z_][a-z0-9_]*)/g;
const TABLE_BLOCK_REGEX =
  /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([a-z_][a-z0-9_]*)\s*\(([\s\S]*?)\);/g;
const ALTER_ADD_COLUMN_REGEX =
  /ALTER\s+TABLE\s+([a-z_][a-z0-9_]*)\s+ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+([a-z_][a-z0-9_]*)/g;
const SKIPPED_TABLE_TOKENS = new Set([
  'primary',
  'unique',
  'constraint',
  'foreign',
  'check',
  // Multi-line generated-column expressions (e.g. price_numeric's CASE) put
  // expression keywords at line start — they are not column names.
  'case',
  'when',
  'else',
  'end',
]);

export function parseRelationNames(sql: string): string[] {
  return Array.from(sql.matchAll(RELATION_REGEX), (match) => match[1]);
}

export function parseTableColumns(sql: string): Map<string, string[]> {
  const tables = new Map<string, string[]>();

  for (const match of sql.matchAll(TABLE_BLOCK_REGEX)) {
    const [, tableName, body] = match;
    const columns: string[] = [];

    for (const rawLine of body.split('\n')) {
      const line = rawLine.trim();
      if (!line || line.startsWith('--')) {
        continue;
      }

      const token = line.split(/\s+/)[0]?.replace(/[,()]/g, '').toLowerCase();
      if (!token || SKIPPED_TABLE_TOKENS.has(token)) {
        continue;
      }

      columns.push(token);
    }

    tables.set(tableName, columns);
  }

  for (const match of sql.matchAll(ALTER_ADD_COLUMN_REGEX)) {
    const [, tableName, columnName] = match;
    const columns = tables.get(tableName) ?? [];
    if (!columns.includes(columnName)) {
      columns.push(columnName);
    }
    tables.set(tableName, columns);
  }

  return tables;
}

/** Indexer schema SQL, minus the generated `combined_schema.sql`. */
export async function loadIndexerSchemas(
  schemaDir = INDEXER_SCHEMA_DIR
): Promise<{
  relationNames: Set<string>;
  tableColumns: Map<string, string[]>;
}> {
  const files = (await readdir(schemaDir))
    .filter(
      (entry) => entry.endsWith('.sql') && entry !== 'combined_schema.sql'
    )
    .sort();

  const relationNames = new Set<string>();
  const tableColumns = new Map<string, string[]>();

  for (const fileName of files) {
    const sql = await readFile(path.join(schemaDir, fileName), 'utf8');

    for (const name of parseRelationNames(sql)) {
      relationNames.add(name);
    }

    for (const [tableName, columns] of parseTableColumns(sql)) {
      tableColumns.set(tableName, columns);
    }
  }

  return { relationNames, tableColumns };
}

export type PublicColumnMismatch = {
  table: string;
  missingColumns: string[];
  extraColumns: string[];
};

/** Public tables whose catalog columns differ from the schema SQL. */
export function publicColumnMismatches(
  publicTables: ReadonlyArray<{ name: string; columns: readonly string[] }>,
  tableColumns: Map<string, string[]>
): PublicColumnMismatch[] {
  return publicTables
    .filter((table) => tableColumns.has(table.name))
    .map((table) => {
      const actualColumns = tableColumns.get(table.name) ?? [];
      return {
        table: table.name,
        missingColumns: actualColumns.filter(
          (column) => !table.columns.includes(column)
        ),
        extraColumns: table.columns.filter(
          (column) => !actualColumns.includes(column)
        ),
      };
    })
    .filter(
      (result) =>
        result.missingColumns.length > 0 || result.extraColumns.length > 0
    );
}
