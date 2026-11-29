
import { type QueryInterface, QueryTypes } from 'sequelize';

const roles = [
  {
    name: 'customer',
    description: 'مستخدم يستطيع تصفح الألعاب واستئجارها وتقييمها.',
  },
  {
    name: 'admin',
    description: 'مسؤول يستطيع إدارة الألعاب والطلبات والمستخدمين.',
  },
];

interface ExistingRole {
  name: string;
}

interface SeederContext {
  context: QueryInterface;
}

export async function up({ context }: SeederContext): Promise<void> {
  await context.sequelize.transaction(async (transaction) => {
    const existingRoles = await context.sequelize.query<ExistingRole>(
      `SELECT name FROM roles WHERE name IN (:names)`,
      {
        replacements: { names: roles.map((role) => role.name) },
        type: QueryTypes.SELECT,
        transaction,
      },
    );

    const existingNames = new Set(existingRoles.map((role) => role.name));

    const missingRoles = roles.filter(
      (role) => !existingNames.has(role.name),
    );

    if (missingRoles.length === 0) {
      console.log('Roles seeder: all roles already exist.');
      return;
    }

    await context.bulkInsert('roles', missingRoles, { transaction });

    console.log(`Roles seeder: inserted ${missingRoles.length} role(s).`);
  });
}

export async function down({ context }: SeederContext): Promise<void> {
  await context.sequelize.transaction(async (transaction) => {
    // لا نحذف أي Role ما زال مستخدماً من أحد المستخدمين.
    await context.sequelize.query(
      `DELETE FROM roles
       WHERE name IN (:names)
         AND NOT EXISTS (
           SELECT 1
           FROM users
           WHERE users.role_id = roles.id
         )`,
      {
        replacements: { names: roles.map((role) => role.name) },
        transaction,
      },
    );
  });
}
