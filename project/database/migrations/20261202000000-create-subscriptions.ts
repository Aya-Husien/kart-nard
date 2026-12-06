import { DataTypes, literal, type QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.createTable(
      'subscriptions',
      {
        id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
        user_id: {
          type: DataTypes.INTEGER,
          allowNull: false,
          references: { model: 'users', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        package_id: {
          type: DataTypes.INTEGER,
          allowNull: false,
          references: { model: 'packages', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        cafe_id: {
          type: DataTypes.INTEGER,
          allowNull: true,
          references: { model: 'cafes', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        status: {
          type: DataTypes.ENUM('PENDING', 'APPROVED', 'ACTIVE', 'COMPLETED', 'REJECTED', 'CANCELLED', 'EXPIRED'),
          allowNull: false,
          defaultValue: 'PENDING',
        },
        package_price_snapshot: {
          type: DataTypes.DECIMAL(12, 2),
          allowNull: false,
        },
        admin_approved_by: {
          type: DataTypes.INTEGER,
          allowNull: true,
          references: { model: 'users', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        admin_approved_at: { type: DataTypes.DATE, allowNull: true },
        selection_deadline_at: { type: DataTypes.DATE, allowNull: true },
        games_finalized_at: { type: DataTypes.DATE, allowNull: true },
        first_delivery_at: { type: DataTypes.DATE, allowNull: true },
        cancelled_by: {
          type: DataTypes.INTEGER,
          allowNull: true,
          references: { model: 'users', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        cancelled_at: { type: DataTypes.DATE, allowNull: true },
        admin_rejection_reason: { type: DataTypes.TEXT, allowNull: true },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: literal('CURRENT_TIMESTAMP') },
        updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: literal('CURRENT_TIMESTAMP') },
      },
      { transaction },
    );

    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_price_snapshot_valid" CHECK (package_price_snapshot >= 0)`,
      { transaction },
    );

    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_state_machine_check" CHECK (
         (status = 'PENDING' AND admin_approved_by IS NULL AND admin_approved_at IS NULL AND selection_deadline_at IS NULL AND games_finalized_at IS NULL AND first_delivery_at IS NULL AND cancelled_by IS NULL AND cancelled_at IS NULL AND admin_rejection_reason IS NULL)
      OR (status = 'APPROVED' AND admin_approved_by IS NOT NULL AND admin_approved_at IS NOT NULL AND selection_deadline_at IS NOT NULL AND games_finalized_at IS NULL AND first_delivery_at IS NULL AND cancelled_by IS NULL AND cancelled_at IS NULL AND admin_rejection_reason IS NULL)
      OR (status = 'ACTIVE' AND admin_approved_by IS NOT NULL AND admin_approved_at IS NOT NULL AND selection_deadline_at IS NOT NULL AND games_finalized_at IS NOT NULL AND first_delivery_at IS NOT NULL AND cancelled_by IS NULL AND cancelled_at IS NULL AND admin_rejection_reason IS NULL)
      OR (status = 'COMPLETED' AND admin_approved_by IS NOT NULL AND admin_approved_at IS NOT NULL AND selection_deadline_at IS NOT NULL AND games_finalized_at IS NOT NULL AND first_delivery_at IS NOT NULL AND cancelled_by IS NULL AND cancelled_at IS NULL AND admin_rejection_reason IS NULL)
      OR (status = 'REJECTED' AND admin_approved_by IS NOT NULL AND admin_approved_at IS NOT NULL AND selection_deadline_at IS NOT NULL AND admin_rejection_reason IS NOT NULL AND btrim(admin_rejection_reason) <> '')
      OR (status = 'CANCELLED' AND cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL)
      OR (status = 'EXPIRED' AND admin_approved_by IS NOT NULL AND admin_approved_at IS NOT NULL AND selection_deadline_at IS NOT NULL AND games_finalized_at IS NULL)
       )`,
      { transaction },
    );

    await queryInterface.sequelize.query(
      `ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_delivery_window_check" CHECK (
         first_delivery_at IS NULL OR games_finalized_at IS NULL OR first_delivery_at >= games_finalized_at + INTERVAL '24 hours'
       )`,
      { transaction },
    );

    await queryInterface.sequelize.query(
      `CREATE UNIQUE INDEX "subscriptions_one_non_ended_per_user" ON "subscriptions" (user_id) WHERE status IN ('PENDING', 'APPROVED', 'ACTIVE')`,
      { transaction },
    );

    await queryInterface.addIndex('subscriptions', ['status', 'created_at'], { name: 'subscriptions_status_created_idx', transaction });
    await queryInterface.addIndex('subscriptions', ['status', 'selection_deadline_at'], { name: 'subscriptions_status_deadline_idx', transaction });
    await queryInterface.addIndex('subscriptions', ['user_id', 'id'], { name: 'subscriptions_user_id_id_idx', transaction });
  });
}

export async function down(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.dropTable('subscriptions', { transaction });
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_subscriptions_status"', { transaction });
  });
}
