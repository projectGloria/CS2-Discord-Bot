import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Database, Statement } from '../src/store.ts';

const MIGRATIONS = join(import.meta.dirname, '..', 'migrations');

/** An empty database in memory that works like Cloudflare's, with the bot's tables. */
export function emptyDatabase(): Database {
  const db = new DatabaseSync(':memory:');
  for (const file of readdirSync(MIGRATIONS).sort()) db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));

  const statement = (sql: string, values: (string | number)[] = []): Statement => ({
    bind: (...bound) => statement(sql, bound),
    all: async <T>() => ({ results: db.prepare(sql).all(...values).map((row) => ({ ...row })) as T[] }),
    first: async <T>() => (await statement(sql, values).all<T>()).results[0] ?? null,
  });
  return {
    prepare: (sql) => statement(sql),
    batch: async (statements) => {
      for (const s of statements) await s.all();
    },
  };
}
