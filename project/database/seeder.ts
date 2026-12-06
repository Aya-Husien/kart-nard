import 'dotenv/config';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Sequelize, type QueryInterface } from 'sequelize';

// Normal runs preserve existing records. Only the orders seeder supports
// an explicit fixture-scoped reset: npm run seed -- orders --reset.
const SEED_ORDER = [
  'roles',
  'categories',
  'package',
  'customers',
  'games',
  'media',
  'reviews',
  'cafes',
  'booking-slots',
  'orders',
  'favorites',
  'statistics',
] as const;

const SEEDERS_DIR = join(import.meta.dirname, 'seeders');
const SUFFIX = '.seeder.ts';

type SeederModule = {
  up: (args: { context: QueryInterface; reset?: boolean }) => Promise<void>;
};

function checkSeedOrder(): void {
  const onDisk = readdirSync(SEEDERS_DIR)
    .filter((f) => f.endsWith(SUFFIX))
    .map((f) => f.slice(0, -SUFFIX.length));

  const listed = new Set<string>(SEED_ORDER);
  const unlisted = onDisk.filter((name) => !listed.has(name));
  const missing = SEED_ORDER.filter((name) => !onDisk.includes(name));

  if (unlisted.length || missing.length) {
    throw new Error(
      'SEED_ORDER in database/seeder.ts is out of date.' +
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
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo seeding is disabled in production');
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is missing');

  checkSeedOrder();

  const args = process.argv.slice(2);
  const reset = args.includes('--reset');
  const namesArgs = args.filter((arg) => arg !== '--reset');

  if (
    namesArgs.length > 1 ||
    args.filter((arg) => arg === '--reset').length > 1
  ) {
    throw new Error('Usage: npm run seed -- [seeder] [--reset]');
  }

  const names = resolveRequested(namesArgs[0]);

  if (reset && (names.length !== 1 || names[0] !== 'orders')) {
    throw new Error('--reset is supported only for the orders demo seeder');
  }

  const sequelize = new Sequelize(databaseUrl, {
    dialect: 'postgres',
    logging: false,
  });

  try {
    await sequelize.authenticate();

    for (const name of names) {
      const file = pathToFileURL(
        join(SEEDERS_DIR, name + SUFFIX),
      ).href;

      const seeder = (await import(file)) as SeederModule;
      console.log(`== ${name}`);
      await seeder.up({
        context: sequelize.getQueryInterface(),
        reset,
      });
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
