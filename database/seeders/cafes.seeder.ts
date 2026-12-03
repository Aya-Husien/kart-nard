import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { QueryTypes, type QueryInterface } from 'sequelize';

import { MediaStorageService } from '../../src/modules/media/media-storage.service.js';

interface SeederContext {
  context: QueryInterface;
}

interface CafeRow {
  id: number;
  name: string;
  phone: string;
}

interface GameRow {
  id: number;
  name: string;
}

interface ExistingMediaRow {
  owner_id: number;
  media_url: string;
}

const OWNER_TYPE = 'CAFE';

export const cafes = [
  {
    name: 'مقهى النرد',
    description: 'كافيه لمحبي ألعاب الاستراتيجية والتخطيط والتحديات الذهنية.',
    opens_at: '10:00',
    closes_at: '23:00',
    address: 'دمشق - المزة',
    phone: '0991000001',
    status: 'ACTIVE',
    gameNames: ['كاتان', 'ريسك', 'شطرنج'],
  },
  {
    name: 'بيت الألعاب',
    description: 'مكان مناسب لجلسات الأصدقاء والألعاب الجماعية المليئة بالمرح.',
    opens_at: '11:00',
    closes_at: '00:00',
    address: 'دمشق - أبو رمانة',
    phone: '0991000002',
    status: 'ACTIVE',
    gameNames: ['أونو', 'القطط المتفجرة', 'جنغا'],
  },
  {
    name: 'ركن المرح',
    description: 'كافيه عائلي يضم ألعاباً خفيفة وممتعة تناسب مختلف الأعمار.',
    opens_at: '09:00',
    closes_at: '22:00',
    address: 'دمشق - الشعلان',
    phone: '0991000003',
    status: 'ACTIVE',
    gameNames: ['تويستر', 'خمّن من؟', 'بطاقات الذاكرة'],
  },
  {
    name: 'استراحة الأذكياء',
    description: 'وجهة لمحبي الألغاز والتفكير وحل المشكلات والتحديات الذهنية.',
    opens_at: '12:00',
    closes_at: '01:00',
    address: 'دمشق - كفرسوسة',
    phone: '0991000004',
    status: 'ACTIVE',
    gameNames: ['مكعب روبيك', 'تحدي سودوكو', 'العقل المدبر'],
  },
  {
    name: 'مقهى الحكايات',
    description: 'جلسات اجتماعية تجمع بين القصص والخيال والتواصل بين الأصدقاء.',
    opens_at: '10:00',
    closes_at: '23:30',
    address: 'دمشق - المالكي',
    phone: '0991000005',
    status: 'ACTIVE',
    gameNames: ['ديكسيت', 'الأسماء الحركية', 'تابو'],
  },
  {
    name: 'لمة وألعاب',
    description: 'مكان مخصص للّمة العائلية والألعاب الكلاسيكية والتنافس الودي.',
    opens_at: '10:00',
    closes_at: '22:30',
    address: 'دمشق - جرمانا',
    phone: '0991000006',
    status: 'ACTIVE',
    gameNames: ['مونوبولي', 'لودو', 'دومينو'],
  },
  {
    name: 'مقهى التحدي',
    description: 'كافيه لعشاق المنافسة والاختبارات الثقافية والألعاب السريعة.',
    opens_at: '09:00',
    closes_at: '21:00',
    address: 'دمشق - ركن الدين',
    phone: '0991000007',
    status: 'ACTIVE',
    gameNames: ['تريفيال بيرسوت', 'سيكوينس', 'أربعة في صف'],
  },
  {
    name: 'عالم المغامرات',
    description: 'مساحة لعشاق المغامرات والتعاون والعمل الجماعي للوصول إلى الهدف.',
    opens_at: '08:00',
    closes_at: '23:00',
    address: 'دمشق - الميدان',
    phone: '0991000008',
    status: 'ACTIVE',
    gameNames: ['الوباء', 'الجزيرة المحرمة', 'العقل'],
  },
  {
    name: 'مقهى المحطات',
    description: 'كافيه لمحبي التخطيط والرحلات وبناء الاستراتيجيات والتنافس.',
    opens_at: '11:00',
    closes_at: '00:00',
    address: 'دمشق - مشروع دمر',
    phone: '0991000009',
    status: 'INACTIVE',
    gameNames: ['تذكرة القطار', 'لعبة الحياة', 'طاولة الزهر'],
  },
  {
    name: 'فسحة ألوان',
    description: 'كافيه مريح للأصدقاء والعائلات مع ألعاب متنوعة وجلسات ممتعة.',
    opens_at: '10:00',
    closes_at: '22:00',
    address: 'دمشق - باب توما',
    phone: '0991000010',
    status: 'ACTIVE',
    gameNames: ['سكرابل', 'ورق الشدة', 'ساعة الذروة'],
  },
] as const;

const PLACEHOLDER_SOURCE = resolve(
  process.cwd(),
  'database',
  'seeders',
  'assets',
  'cafe-placeholder.png',
);

export async function up({ context }: SeederContext): Promise<void> {
  const now = new Date();
  const phones = cafes.map((cafe) => cafe.phone);

  // =====================================================
  // 1. إضافة الكافيهات أو تحديث الكافيهات الموجودة
  // =====================================================

  const existingCafes = await context.sequelize.query<CafeRow>(
    `SELECT id, name, phone
       FROM cafes
      WHERE phone IN (:phones)`,
    {
      replacements: { phones },
      type: QueryTypes.SELECT,
    },
  );

  const cafesByPhone = new Map(
    existingCafes.map((cafe) => [cafe.phone, cafe]),
  );

  await context.sequelize.transaction(async (transaction) => {
    for (const cafe of cafes) {
      const { gameNames, ...cafeData } = cafe;
      const existing = cafesByPhone.get(cafe.phone);

      if (existing) {
        // تحديث السجل الموجود، بما فيه الاسم العربي
        await context.bulkUpdate(
          'cafes',
          {
            ...cafeData,
            updated_at: now,
          },
          { id: existing.id },
          { transaction },
        );
      } else {
        // إضافة الكافيه إذا لم يكن موجوداً
        await context.bulkInsert(
          'cafes',
          [
            {
              ...cafeData,
              created_at: now,
              updated_at: now,
            },
          ],
          { transaction },
        );
      }
    }
  });

  // =====================================================
  // 2. جلب معرفات الكافيهات بعد الإضافة والتحديث
  // =====================================================

  const allCafes = await context.sequelize.query<CafeRow>(
    `SELECT id, name, phone
       FROM cafes
      WHERE phone IN (:phones)`,
    {
      replacements: { phones },
      type: QueryTypes.SELECT,
    },
  );

  if (allCafes.length !== cafes.length) {
    throw new Error('Some cafes could not be found after seeding.');
  }

  const cafeIdsByPhone = new Map(
    allCafes.map((cafe) => [cafe.phone, cafe.id]),
  );

  // =====================================================
  // 3. جلب الألعاب المطلوبة والتحقق من وجودها
  // =====================================================

  const requiredGameNames = [
    ...new Set(cafes.flatMap((cafe) => cafe.gameNames)),
  ];

  const games = await context.sequelize.query<GameRow>(
    `SELECT id, name
       FROM games
      WHERE name IN (:names)`,
    {
      replacements: { names: requiredGameNames },
      type: QueryTypes.SELECT,
    },
  );

  const gamesByName = new Map(
    games.map((game) => [game.name, game.id]),
  );

  const missingGames = requiredGameNames.filter(
    (name) => !gamesByName.has(name),
  );

  if (missingGames.length > 0) {
    throw new Error(
      `Missing games. Run games seeder first: ${missingGames.join(', ')}`,
    );
  }

  // =====================================================
  // 4. إنشاء علاقات الكافيهات والألعاب دون تكرار
  // =====================================================

  const cafeGameRecords = cafes.flatMap((cafe) => {
    const cafeId = cafeIdsByPhone.get(cafe.phone);

    if (!cafeId) {
      throw new Error(`Cafe not found: ${cafe.name}`);
    }

    return cafe.gameNames.map((gameName) => {
      const gameId = gamesByName.get(gameName);

      if (!gameId) {
        throw new Error(`Game not found: ${gameName}`);
      }

      return {
        cafe_id: cafeId,
        game_id: gameId,
      };
    });
  });

  const existingLinks = await context.sequelize.query<{
    cafe_id: number;
    game_id: number;
  }>(
    `SELECT cafe_id, game_id
       FROM cafe_games
      WHERE cafe_id IN (:cafeIds)`,
    {
      replacements: {
        cafeIds: allCafes.map((cafe) => cafe.id),
      },
      type: QueryTypes.SELECT,
    },
  );

  const existingLinkKeys = new Set(
    existingLinks.map(
      (link) => `${link.cafe_id}:${link.game_id}`,
    ),
  );

  const newLinks = cafeGameRecords.filter(
    (link) =>
      !existingLinkKeys.has(`${link.cafe_id}:${link.game_id}`),
  );

  if (newLinks.length > 0) {
    await context.sequelize.transaction(async (transaction) => {
      await context.bulkInsert('cafe_games', newLinks, {
        transaction,
      });
    });
  }

  // =====================================================
  // 5. معرفة الكافيهات التي لديها صورة أساسية
  // =====================================================

  const existingMedia = await context.sequelize.query<ExistingMediaRow>(
    `SELECT owner_id, media_url
       FROM media
      WHERE owner_type = 'CAFE'
        AND owner_id IN (:cafeIds)
        AND media_type = 'IMAGE'
        AND is_primary = true`,
    {
      replacements: {
        cafeIds: allCafes.map((cafe) => cafe.id),
      },
      type: QueryTypes.SELECT,
    },
  );

  const cafesWithImage = new Set(
    existingMedia.map((media) => media.owner_id),
  );

  const cafesWithoutImage = allCafes.filter(
    (cafe) => !cafesWithImage.has(cafe.id),
  );

  // =====================================================
  // 6. حفظ نسخة لكل كافيه بنفس مسار MediaService: cafe/{cafeId}
  // =====================================================

  if (cafesWithoutImage.length > 0) {
    const imageBuffer = await readFile(PLACEHOLDER_SOURCE);
    const mediaStorage = new MediaStorageService();

    const mediaRecords: Array<{
      owner_type: string;
      owner_id: number;
      media_url: string;
      media_type: string;
      is_primary: boolean;
      created_at: Date;
    }> = [];

    for (const cafe of cafesWithoutImage) {
      const mediaUrl = await mediaStorage.save(
        `${OWNER_TYPE.toLowerCase()}/${cafe.id}`,
        'png',
        imageBuffer,
      );

      mediaRecords.push({
        owner_type: OWNER_TYPE,
        owner_id: cafe.id,
        media_url: mediaUrl,
        media_type: 'IMAGE',
        is_primary: true,
        created_at: now,
      });
    }

    await context.sequelize.transaction(async (transaction) => {
      await context.bulkInsert('media', mediaRecords, {
        transaction,
      });
    });

    console.log(
      `Added primary images to ${mediaRecords.length} cafes.`,
    );
  } else {
    console.log('All cafes already have primary images.');
  }

  console.log(`Seeded/updated ${allCafes.length} cafes.`);
  console.log(`Added ${newLinks.length} cafe-game relationships.`);
}

// =====================================================
// Down: التراجع عن بيانات الكافيهات التجريبية
// =====================================================

export async function down({ context }: SeederContext): Promise<void> {
  const phones = cafes.map((cafe) => cafe.phone);

  const seededCafes = await context.sequelize.query<CafeRow>(
    `SELECT id, name, phone
       FROM cafes
      WHERE phone IN (:phones)`,
    {
      replacements: { phones },
      type: QueryTypes.SELECT,
    },
  );

  const cafeIds = seededCafes.map((cafe) => cafe.id);

  if (cafeIds.length === 0) {
    console.log('No seeded cafes found.');
    return;
  }

  await context.sequelize.transaction(async (transaction) => {
    // حذف سجلات الصور التابعة للكافيهات التجريبية
    await context.bulkDelete(
      'media',
      {
        owner_type: 'CAFE',
        owner_id: cafeIds,
      },
      { transaction },
    );

    // حذف علاقات الألعاب
    await context.bulkDelete(
      'cafe_games',
      {
        cafe_id: cafeIds,
      },
      { transaction },
    );

    // حذف الكافيهات التجريبية
    await context.bulkDelete(
      'cafes',
      {
        id: cafeIds,
      },
      { transaction },
    );
  });

  // لا نحذف ملفات الصور الفعلية من التخزين المحلي.

  console.log(`Rolled back ${cafeIds.length} cafes.`);
}