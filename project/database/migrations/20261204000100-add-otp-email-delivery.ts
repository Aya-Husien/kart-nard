import { DataTypes, type QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.addColumn('verification_codes', 'delivery_payload', { type: DataTypes.TEXT, allowNull: true }, { transaction });
    await queryInterface.addColumn('verification_codes', 'delivery_next_at', { type: DataTypes.DATE, allowNull: true }, { transaction });
    await queryInterface.addColumn('verification_codes', 'delivery_attempts', { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }, { transaction });
    await queryInterface.sequelize.query('ALTER TABLE verification_codes ADD CONSTRAINT verification_codes_delivery_attempts_nonnegative CHECK (delivery_attempts >= 0)', { transaction });
    await queryInterface.sequelize.query(`CREATE INDEX verification_codes_otp_delivery_idx
      ON verification_codes (delivery_next_at, id)
      WHERE type = 'EMAIL_VERIFICATION' AND delivery_payload IS NOT NULL AND used_at IS NULL AND invalidated_at IS NULL`, { transaction });
    await queryInterface.sequelize.query(`CREATE INDEX verification_codes_otp_expiry_idx
      ON verification_codes (expires_at) WHERE type = 'EMAIL_VERIFICATION'`, { transaction });
  });
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query('DROP INDEX verification_codes_otp_expiry_idx', { transaction });
    await queryInterface.sequelize.query('DROP INDEX verification_codes_otp_delivery_idx', { transaction });
    await queryInterface.sequelize.query('ALTER TABLE verification_codes DROP CONSTRAINT verification_codes_delivery_attempts_nonnegative', { transaction });
    await queryInterface.removeColumn('verification_codes', 'delivery_attempts', { transaction });
    await queryInterface.removeColumn('verification_codes', 'delivery_next_at', { transaction });
    await queryInterface.removeColumn('verification_codes', 'delivery_payload', { transaction });
  });
}
