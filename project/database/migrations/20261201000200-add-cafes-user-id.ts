import { DataTypes, type QueryInterface } from 'sequelize';

// Existing cafes stay ownerless (user_id NULL). Cafes created by an approved application belong to its user.
export async function up(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.addColumn(
      'cafes',
      'user_id',
      {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      { transaction },
    );
    // One cafe per user. NULLs never collide, so ownerless cafes are unaffected.
    await queryInterface.addIndex('cafes', ['user_id'], { name: 'cafes_user_id_uq', unique: true, transaction });
  });
}

export async function down(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.removeColumn('cafes', 'user_id', { transaction });
  });
}
