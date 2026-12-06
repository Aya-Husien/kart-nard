import { DataTypes, Op, type QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {

    await queryInterface.removeColumn('games', 'age_group', { transaction });

    await queryInterface.addColumn(
      'games',
      'min_age',
      {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 6,
      },
      { transaction },
    );

    await queryInterface.addConstraint('games', {
      fields: ['min_age'],
      type: 'check',
      name: 'games_min_age_positive',
      where: { min_age: { [Op.gt]: 0 } },
      transaction,
    });
  });
}

export async function down(queryInterface: QueryInterface) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.removeConstraint('games', 'games_min_age_positive', {
      transaction,
    });

    await queryInterface.removeColumn('games', 'min_age', { transaction });

    await queryInterface.addColumn(
      'games',
      'age_group',
      {
        type: DataTypes.ENUM('CHILD', 'YOUNG'),
        allowNull: false,
      },
      { transaction },
    );
  });
}