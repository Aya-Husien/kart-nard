import { Op, QueryTypes, type QueryInterface } from 'sequelize';

const categories = [
  {
    name: 'استراتيجية',
    description: 'ألعاب تعتمد على التخطيط والتفكير واتخاذ القرارات والتنافس الذكي.',
  },
  {
    name: 'حفلات ولمات',
    description: 'ألعاب جماعية ممتعة ومليئة بالضحك والتفاعل، مناسبة للحفلات والتجمعات.',
  },
  {
    name: 'ألغاز',
    description: 'ألعاب تعتمد على حل الألغاز والتفكير المنطقي واختبار الذكاء.',
  },
  {
    name: 'أطفال',
    description: 'ألعاب بسيطة وممتعة مصممة للأطفال وتناسب أعمارهم وقدراتهم.',
  },
  {
    name: 'كلاسيكيات',
    description: 'ألعاب شعبية ومعروفة مثل الطاولة والشطرنج والدومينو وورق الشدة.',
  },
  {
    name: 'عائلية',
    description: 'ألعاب سهلة التعلم ومناسبة لجميع الأعمار، تجمع أفراد العائلة في جلسة واحدة.',
  },
  {
    name: 'كلمات وثقافة عامة',
    description: 'ألعاب تعتمد على الأسئلة وتحديات المعلومات العامة وتخمين الكلمات، ومناسبة للجلسات الطويلة.',
  },
  {
    name: 'تعاونية',
    description: 'ألعاب يتعاون فيها جميع اللاعبين ضد اللعبة بدلاً من التنافس فيما بينهم.',
  },
];

export async function up({
  context,
}: {
  context: QueryInterface;
}) {
  await context.sequelize.transaction(async (transaction) => {
    // Insert only the categories that are missing. Deleting and re-inserting
    // would fail once games reference them (games.category_id is RESTRICT).
    const existing = await context.sequelize.query<{ name: string }>(
      'SELECT name FROM categories',
      { type: QueryTypes.SELECT, transaction },
    );
    const existingNames = new Set(existing.map((category) => category.name));
    const missing = categories.filter(
      (category) => !existingNames.has(category.name),
    );

    if (missing.length > 0) {
      await context.bulkInsert('categories', missing, { transaction });
    }

    console.log(`Categories seeder: inserted ${missing.length} categories.`);
  });
}

export async function down({
  context,
}: {
  context: QueryInterface;
}) {
  await context.sequelize.transaction(async (transaction) => {
    await context.bulkDelete(
      'categories',
      {
        name: {
          [Op.in]: categories.map((category) => category.name),
        },
      },
      { transaction },
    );
  });
}
