import { DataTypes, type QueryInterface } from 'sequelize';

/** Cafe registration is independent from subscription selection. */
export async function up(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.removeColumn('cafe_applications', 'package_id', { transaction });
  });
}

/** Restores a nullable legacy column; historical package choices cannot be reconstructed. */
export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.addColumn(
      'cafe_applications',
      'package_id',
      {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: 'packages', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      { transaction },
    );
  });
}
