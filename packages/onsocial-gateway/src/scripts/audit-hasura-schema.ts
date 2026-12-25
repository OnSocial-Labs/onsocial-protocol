#!/usr/bin/env node

import {
  ADMIN_ONLY_TABLES,
  INTENTIONALLY_UNEXPOSED_RELATIONS,
  PUBLIC_TABLES,
} from '../config/hasuraPermissionCatalog.js';
import {
  loadIndexerSchemas,
  publicColumnMismatches,
} from './hasura-schema-sql.js';

function formatList(values: string[]): string {
  return values.length === 0 ? 'none' : values.join(', ');
}

async function main(): Promise<void> {
  const { relationNames, tableColumns } = await loadIndexerSchemas();

  const publicNames = new Set(PUBLIC_TABLES.map((table) => table.name));
  const adminOnlyNames = new Set(ADMIN_ONLY_TABLES);
  const intentionallyUnexposed = new Set(INTENTIONALLY_UNEXPOSED_RELATIONS);

  const missingPublicRelations = PUBLIC_TABLES.map(
    (table) => table.name
  ).filter((name) => !relationNames.has(name));

  const uncoveredRelations = Array.from(relationNames)
    .filter(
      (name) =>
        !publicNames.has(name) &&
        !adminOnlyNames.has(name) &&
        !intentionallyUnexposed.has(name) &&
        name !== 'schema_migrations'
    )
    .sort();

  const unexpectedIntentionalRelations =
    INTENTIONALLY_UNEXPOSED_RELATIONS.filter(
      (name) => !relationNames.has(name)
    );

  const columnMismatches = publicColumnMismatches(PUBLIC_TABLES, tableColumns);

  console.log('Hasura schema audit');
  console.log(`Public relations configured: ${PUBLIC_TABLES.length}`);
  console.log(`Relations discovered in schema SQL: ${relationNames.size}`);
  console.log('');
  console.log(
    `Missing configured public relations: ${formatList(missingPublicRelations)}`
  );
  console.log(`Uncovered schema relations: ${formatList(uncoveredRelations)}`);
  console.log(
    `Intentional omissions missing from schema: ${formatList(unexpectedIntentionalRelations)}`
  );

  if (columnMismatches.length > 0) {
    console.log('');
    console.log('Column mismatches:');
    for (const mismatch of columnMismatches) {
      console.log(`- ${mismatch.table}`);
      console.log(
        `  missing in catalog: ${formatList(mismatch.missingColumns)}`
      );
      console.log(`  extra in catalog: ${formatList(mismatch.extraColumns)}`);
    }
  }

  if (
    missingPublicRelations.length > 0 ||
    uncoveredRelations.length > 0 ||
    columnMismatches.length > 0 ||
    unexpectedIntentionalRelations.length > 0
  ) {
    process.exitCode = 1;
    return;
  }

  console.log('');
  console.log('Audit passed');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
