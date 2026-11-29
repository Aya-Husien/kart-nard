import { DataTypes, literal, type QueryInterface } from 'sequelize';

export async function up(context: QueryInterface) {
  await context.sequelize.transaction(async (transaction) => {
    await context.createTable(
      'media',
      {
        id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
        owner_type: { type: DataTypes.STRING(50), allowNull: false },
        owner_id: { type: DataTypes.INTEGER, allowNull: false },
        media_url: { type: DataTypes.TEXT, allowNull: false },
        media_type: { type: DataTypes.ENUM('IMAGE', 'VIDEO', 'PDF'), allowNull: false },
        is_primary: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: literal('CURRENT_TIMESTAMP') },
      },
      { transaction },
    );
    await context.sequelize.query(
      `ALTER TABLE "media" ADD CONSTRAINT "media_primary_image_only" CHECK (NOT is_primary OR media_type = 'IMAGE')`,
      { transaction },
    );
    await context.addIndex('media', ['owner_type', 'owner_id'], { name: 'media_owner_idx', transaction });
    await context.sequelize.query(
      `CREATE UNIQUE INDEX "media_one_primary_idx" ON "media" (owner_type, owner_id) WHERE is_primary`,
      { transaction },
    );

    await context.dropTable('game_media', { transaction });
    await context.sequelize.query('DROP TYPE IF EXISTS "enum_game_media_media_type"', { transaction });
  });
}

export async function down(context: QueryInterface) {
  await context.sequelize.transaction(async (transaction) => {
    await context.dropTable('media', { transaction });
    await context.sequelize.query('DROP TYPE IF EXISTS "enum_media_media_type"', { transaction });

    await context.createTable(
      'game_media',
      {
        id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
        game_id: {
          type: DataTypes.INTEGER,
          allowNull: false,
          references: { model: 'games', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        media_url: { type: DataTypes.TEXT, allowNull: false },
        media_type: { type: DataTypes.ENUM('IMAGE', 'VIDEO', 'PDF'), allowNull: false },
        is_primary: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: literal('CURRENT_TIMESTAMP') },
      },
      { transaction },
    );
    await context.sequelize.query(
      `ALTER TABLE "game_media" ADD CONSTRAINT "game_media_primary_image_only" CHECK (NOT is_primary OR media_type = 'IMAGE')`,
      { transaction },
    );
    await context.addIndex('game_media', ['game_id'], { name: 'game_media_game_idx', transaction });
    await context.sequelize.query(
      'CREATE UNIQUE INDEX game_media_one_primary_idx ON game_media (game_id) WHERE is_primary',
      { transaction },
    );
  });
}