import { DataTypes, literal, type QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.createTable(
      'cafe_applications',
      {
        id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
        user_id: {
          type: DataTypes.INTEGER,
          allowNull: false,
          references: { model: 'users', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        // The B2B package the cafe asked for. Not binding: it only pre-selects the package after approval.
        package_id: {
          type: DataTypes.INTEGER,
          allowNull: false,
          references: { model: 'packages', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        // Cafe details, same shape as the cafes table so approval is a straight copy.
        name: { type: DataTypes.STRING(150), allowNull: false },
        description: { type: DataTypes.TEXT, allowNull: true },
        opens_at: { type: DataTypes.TIME, allowNull: false },
        closes_at: { type: DataTypes.TIME, allowNull: false },
        address: { type: DataTypes.TEXT, allowNull: false },
        phone: { type: DataTypes.STRING(32), allowNull: false },
        status: { type: DataTypes.ENUM('PENDING', 'APPROVED', 'REJECTED'), allowNull: false, defaultValue: 'PENDING' },
        reviewed_by: {
          type: DataTypes.INTEGER,
          allowNull: true,
          references: { model: 'users', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        reviewed_at: { type: DataTypes.DATE, allowNull: true },
        rejection_reason: { type: DataTypes.TEXT, allowNull: true },
        cafe_id: {
          type: DataTypes.INTEGER,
          allowNull: true,
          references: { model: 'cafes', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: literal('CURRENT_TIMESTAMP') },
        updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: literal('CURRENT_TIMESTAMP') },
      },
      { transaction },
    );

    await queryInterface.sequelize.query(
      `ALTER TABLE "cafe_applications" ADD CONSTRAINT "cafe_applications_hours_differ" CHECK (opens_at <> closes_at)`,
      { transaction },
    );
    // The whole state machine in one constraint: a row can only be PENDING, APPROVED (with its cafe) or REJECTED (with a reason).
    await queryInterface.sequelize.query(
      `ALTER TABLE "cafe_applications" ADD CONSTRAINT "cafe_applications_review_state" CHECK (
         (status = 'PENDING'  AND reviewed_by IS NULL AND reviewed_at IS NULL AND cafe_id IS NULL AND rejection_reason IS NULL)
      OR (status = 'APPROVED' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND cafe_id IS NOT NULL AND rejection_reason IS NULL)
      OR (status = 'REJECTED' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND cafe_id IS NULL
          AND rejection_reason IS NOT NULL AND btrim(rejection_reason) <> '')
       )`,
      { transaction },
    );

    // At most one PENDING application per user, enforced by the database (race-safe).
    await queryInterface.sequelize.query(
      `CREATE UNIQUE INDEX "cafe_applications_one_pending_per_user" ON "cafe_applications" (user_id) WHERE status = 'PENDING'`,
      { transaction },
    );
    await queryInterface.addIndex('cafe_applications', ['cafe_id'], { name: 'cafe_applications_cafe_id_uq', unique: true, transaction });
    // Admin list: filter by status, newest first. User list: my applications, newest first.
    await queryInterface.addIndex('cafe_applications', ['status', 'id'], { name: 'cafe_applications_status_id_idx', transaction });
    await queryInterface.addIndex('cafe_applications', ['user_id', 'id'], { name: 'cafe_applications_user_id_id_idx', transaction });
  });
}

export async function down(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.dropTable('cafe_applications', { transaction });
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_cafe_applications_status"', { transaction });
  });
}
