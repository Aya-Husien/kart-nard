import 'dotenv/config';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Sequelize, type QueryInterface } from 'sequelize';

/**
 * Seeder runner.
 *
 *   npm run seed                 -> every seeder, in SEED_ORDER
 *   npm run seed -- games        -> just that one (".seeder.ts" is optional)
 *
 * There is no "already ran" record: every seeder is idempotent (it skips or
 * updates rows that already exist), so running one again is always safe and is
 * how existing databases pick up seed changes, such as the Arabic game names.
 */

/** Dependency order: each seeder only needs the ones before it. */
const SEED_ORDER = [
  'roles',
  'categories',
  'customers',
  'games',
  'media',
  'reviews',
  'cafes',
] as const;

const SEEDERS_DIR = join(import.meta.dirname, 'seeders');
const SUFFIX = '.seeder.ts';

type SeederModule = {
  up: (args: { context: QueryInterface }) => Promise<void>;
};

/** Fails if a seeder file exists that SEED_ORDER does not list, or the reverse. */
function checkSeedOrder(): void {
  const onDisk = readdirSync(SEEDERS_DIR)
    .filter((f) => f.endsWith(SUFFIX))
    .map((f) => f.slice(0, -SUFFIX.length));
  const listed = new Set<string>(SEED_ORDER);
  const unlisted = onDisk.filter((name) => !listed.has(name));
  const missing = SEED_ORDER.filter((name) => !onDisk.includes(name));
  if (unlisted.length || missing.length) {
    throw new Error(
      `SEED_ORDER in database/seeder.ts is out of date.` +
        (unlisted.length ? ` Not listed: ${unlisted.join(', ')}.` : '') +
        (missing.length ? ` No file for: ${missing.join(', ')}.` : ''),
    );
  }
}

function resolveRequested(arg: string | undefined): readonly string[] {
  if (!arg) return SEED_ORDER;
  const name = arg.endsWith(SUFFIX) ? arg.slice(0, -SUFFIX.length) : arg;
  if (!(SEED_ORDER as readonly string[]).includes(name)) {
    throw new Error(
      `Unknown seeder "${arg}". Available: ${SEED_ORDER.join(', ')}`,
    );
  }
  return [name];
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is missing');

  checkSeedOrder();
  const names = resolveRequested(process.argv[2]);

  const sequelize = new Sequelize(databaseUrl, {
    dialect: 'postgres',
    logging: false,
  });
  try {
    await sequelize.authenticate();
    for (const name of names) {
      const file = pathToFileURL(join(SEEDERS_DIR, name + SUFFIX)).href;
      const seeder = (await import(file)) as SeederModule;
      console.log(`== ${name}`);
      await seeder.up({ context: sequelize.getQueryInterface() });
    }
    console.log(`Done: ${names.join(', ')}`);
  } finally {
    await sequelize.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
