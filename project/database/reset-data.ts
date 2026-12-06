import 'dotenv/config';
import { Sequelize } from 'sequelize';

async function main(): Promise<void> {
    if (process.env.NODE_ENV === 'production') {
        throw new Error('Database reset is forbidden in production');
    }

    const databaseUrl = process.env.DATABASE_URL;

    if (!databaseUrl) {
        throw new Error('DATABASE_URL is missing');
    }

    const sequelize = new Sequelize(databaseUrl, {
        dialect: 'postgres',
        logging: false,
    });

    try {
        await sequelize.authenticate();

        await sequelize.query(`
      DO $$
      DECLARE
        table_names TEXT;
      BEGIN
        SELECT string_agg(
          format('%I.%I', schemaname, tablename), ', '
        )
        INTO table_names
        FROM pg_tables
        WHERE schemaname = 'public'
          AND tablename NOT IN ('SequelizeMeta');

        IF table_names IS NOT NULL THEN
          EXECUTE 'TRUNCATE TABLE ' || table_names
            || ' RESTART IDENTITY';
        END IF;
      END $$;
    `);

        console.log('All application data deleted successfully.');
    } finally {
        await sequelize.close();
    }
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});