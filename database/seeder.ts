
import 'dotenv/config';
import { Sequelize } from 'sequelize';
import { Umzug } from 'umzug';
import { pathToFileURL } from 'node:url';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is missing');
}

const sequelize = new Sequelize(databaseUrl, {
  dialect: 'postgres',
  logging: false,
});

const seeder = new Umzug({
  migrations: {
    glob: 'database/seeders/*.seeder.ts',
    resolve: ({ name, path, context }) => ({
      name,
      up: async () => {
        const migration = await import(pathToFileURL(path!).href);
        await migration.up({ context });
      },
      down: async () => {
        const migration = await import(pathToFileURL(path!).href);
        await migration.down({ context });
      },
    }),
  },
  context: sequelize.getQueryInterface(),
  logger: console,
});

async function main() {
  try {
    await sequelize.authenticate();

    const availableSeeders = await seeder.migrations(
  sequelize.getQueryInterface(),
);


    console.log(
      'Available seeders:',
      availableSeeders.map((migration) => migration.name),
    );

    const seederName = process.argv[2];
console.log('Requested seeder:', JSON.stringify(seederName));

console.log(
  'Exact match:',
  availableSeeders.some((migration) => migration.name === seederName),
);
    if (seederName) {
      await seeder.up({
        migrations: [seederName],
      });
    } else {
      await seeder.up({});
    }
  } finally {
    await sequelize.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
