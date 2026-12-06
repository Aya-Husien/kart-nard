import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { QueryTypes, type QueryInterface } from 'sequelize';
import { resolve } from 'node:path';

// عدّلي المسار حسب مكان MediaStorageService في مشروعك
import { MediaStorageService } from '../../src/modules/media/media-storage.service';

interface GameRow {
  id: number;
}

interface ExistingMediaRow {
  owner_id: number;
  media_url: string;
}

interface SeederContext {
  context: QueryInterface;
}

const OWNER_TYPE = 'GAME';

const PLACEHOLDER_SOURCE = resolve(
  __dirname,
  'assets',
  'game-placeholder.png',
);

export async function up({ context }: SeederContext) {
  // 1. جلب الألعاب الموجودة
  const games = await context.sequelize.query<GameRow>(
    'SELECT id FROM games ORDER BY id',
    { type: QueryTypes.SELECT },
  );

  if (games.length === 0) {
    console.log('No games found. Run games seeder first.');
    return;
  }

  const gameIds = games.map((game) => game.id);

  // 2. معرفة الألعاب التي لديها صورة أساسية بالفعل
  const existingMedia = await context.sequelize.query<ExistingMediaRow>(
    `SELECT owner_id, media_url
       FROM media
      WHERE owner_type = 'GAME'
        AND owner_id IN (:gameIds)
        AND is_primary = true
        AND media_type = 'IMAGE'`,
    {
      replacements: { gameIds },
      type: QueryTypes.SELECT,
    },
  );

  const gamesWithPrimaryImage = new Set(
    existingMedia.map((media) => media.owner_id),
  );

  const gamesWithoutImage = gameIds.filter(
    (id) => !gamesWithPrimaryImage.has(id),
  );

  if (gamesWithoutImage.length === 0) {
    console.log('All games already have primary images.');
    return;
  }

  // 3. قراءة الصورة الأصلية من مجلد assets
  const imageBuffer = await readFile(PLACEHOLDER_SOURCE);

  // 4. حفظ نسخة لكل لعبة بنفس مسار MediaService: game/{gameId}
  const storage = new MediaStorageService();
  const now = new Date();

  const mediaRecords: Array<{
    owner_type: string;
    owner_id: number;
    media_url: string;
    media_type: string;
    is_primary: boolean;
    created_at: Date;
  }> = [];

  for (const gameId of gamesWithoutImage) {
    const mediaUrl = await storage.save(
      `${OWNER_TYPE.toLowerCase()}/${gameId}`,
      'png',
      imageBuffer,
    );

    mediaRecords.push({
      owner_type: OWNER_TYPE,
      owner_id: gameId,
      media_url: mediaUrl,
      media_type: 'IMAGE',
      is_primary: true,
      created_at: now,
    });
  }

  // 5. إنشاء السجلات
  await context.sequelize.transaction(async (transaction) => {
    await context.bulkInsert('media', mediaRecords, { transaction });
  });

  console.log(
    `Added placeholder image for ${mediaRecords.length} games.`,
  );
}

export async function down({ context }: SeederContext) {
  // نحذف سجلات الصور المشتركة الخاصة بالألعاب فقط.
  // لا نحذف الملف الفعلي من التخزين؛ فقد يكون مستخدماً من سجلات أخرى.
  const sharedMedia = await context.sequelize.query<{ media_url: string }>(
    `SELECT media_url
       FROM media
      WHERE owner_type = 'GAME'
        AND media_type = 'IMAGE'
        AND is_primary = true
      GROUP BY media_url
     HAVING COUNT(DISTINCT owner_id) > 1`,
    { type: QueryTypes.SELECT },
  );

  if (sharedMedia.length === 0) return;

  const mediaUrls = sharedMedia.map((media) => media.media_url);

  await context.sequelize.transaction(async (transaction) => {
    await context.bulkDelete(
      'media',
      {
        owner_type: 'GAME',
        media_type: 'IMAGE',
        is_primary: true,
        media_url: mediaUrls,
      },
      { transaction },
    );
  });
}