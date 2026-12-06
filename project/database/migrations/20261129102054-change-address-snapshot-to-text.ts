import type { QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface) {
  await queryInterface.sequelize.query(`
    ALTER TABLE orders
    ALTER COLUMN address_snapshot TYPE TEXT
    USING CASE
      WHEN jsonb_typeof(address_snapshot) = 'object'
        THEN concat_ws(', ',
          address_snapshot->>'city',
          address_snapshot->>'address',
          address_snapshot->>'notes'
        )
      ELSE address_snapshot #>> '{}'
    END;
  `);
}

export async function down(queryInterface: QueryInterface) {
  await queryInterface.sequelize.query(`
    ALTER TABLE orders
    ALTER COLUMN address_snapshot TYPE JSONB
    USING to_jsonb(address_snapshot);
  `);
}