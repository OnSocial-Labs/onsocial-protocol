import { describe, expect, it } from 'vitest';
import { PUBLIC_TABLES } from '../../src/config/hasuraPermissionCatalog.js';
import {
  loadIndexerSchemas,
  parseTableColumns,
  publicColumnMismatches,
} from '../../src/scripts/hasura-schema-sql.js';

describe('Hasura public column catalog', () => {
  it('exposes every column the indexer schema adds to a public table', async () => {
    const { tableColumns } = await loadIndexerSchemas();
    expect(publicColumnMismatches(PUBLIC_TABLES, tableColumns)).toEqual([]);
  });

  it('reads columns added by a later ALTER', () => {
    const columns = parseTableColumns(`
      CREATE TABLE IF NOT EXISTS drops (
        id TEXT PRIMARY KEY,
        title TEXT,
        PRIMARY KEY (id)
      );
      ALTER TABLE drops ADD COLUMN IF NOT EXISTS burnable BOOLEAN;
    `);
    expect(
      publicColumnMismatches(
        [{ name: 'drops', columns: ['id', 'title'] }],
        columns
      )
    ).toEqual([
      { table: 'drops', missingColumns: ['burnable'], extraColumns: [] },
    ]);
  });
});
