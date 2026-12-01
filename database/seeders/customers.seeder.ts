import { type QueryInterface, QueryTypes } from 'sequelize';
import * as argon2 from 'argon2';

const customers = [
  { name: 'Ahmad Khalil', email: 'ahmad.khalil@example.com', phone: '+963911000001' },
  { name: 'Sara Hassan', email: 'sara.hassan@example.com', phone: '+963911000002' },
  { name: 'Omar Ali', email: 'omar.ali@example.com', phone: '+963911000003' },
  { name: 'Lina Ahmad', email: 'lina.ahmad@example.com', phone: '+963911000004' },
  { name: 'Khaled Saleh', email: 'khaled.saleh@example.com', phone: '+963911000005' },
  { name: 'Maya Samir', email: 'maya.samir@example.com', phone: '+963911000006' },
  { name: 'Yazan Mahmoud', email: 'yazan.mahmoud@example.com', phone: '+963911000007' },
  { name: 'Nour Ibrahim', email: 'nour.ibrahim@example.com', phone: '+963911000008' },
];

const admins = [
  { name: 'Admin A', email: 'ad-a@gmail.com', phone: '+963911000009' },
  { name: 'Admin B', email: 'ad-b@gmail.com', phone: '+963911000010' },
];

interface RoleRecord {
  id: number;
  name: string;
}

interface ExistingUser {
  email: string;
  role_id: number;
  status: string;
}

interface SeederContext {
  context: QueryInterface;
}

export async function up({ context }: SeederContext): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo accounts must not be seeded in production.');
  }
  const customerPassword = process.env.SEED_CUSTOMER_PASSWORD;
  if (!customerPassword || customerPassword.length < 8) {
    throw new Error('SEED_CUSTOMER_PASSWORD must be provided and contain at least 8 characters.');
  }
  // Development-only fixture password; never use these accounts in production.
  const adminPassword = '12345678';
  const db = context.sequelize;

  await db.transaction(async (transaction) => {
    await db.query('SELECT pg_advisory_xact_lock(41862, 3)', { transaction });
    const roles = await db.query<RoleRecord>(
      `SELECT id, name FROM roles WHERE name IN ('CUSTOMER', 'ADMIN')`,
      { type: QueryTypes.SELECT, transaction },
    );
    const customerRole = roles.find((role) => role.name === 'CUSTOMER');
    const adminRole = roles.find((role) => role.name === 'ADMIN');
    if (!customerRole || !adminRole) {
      throw new Error('CUSTOMER and ADMIN roles must exist. Run roles.seeder.ts first.');
    }

    const emails = [...customers, ...admins].map((user) => user.email);
    const existing = await db.query<ExistingUser>(
      `SELECT email, role_id, status::text FROM users WHERE email IN (:emails)`,
      { replacements: { emails }, type: QueryTypes.SELECT, transaction },
    );
    const byEmail = new Map(existing.map((user) => [user.email, user]));

    // Preserve all existing users; never silently promote an existing account.
    for (const admin of admins) {
      const user = byEmail.get(admin.email);
      if (user && (user.role_id !== adminRole.id || user.status !== 'ACTIVE')) {
        throw new Error(`Existing account ${admin.email} is not an active ADMIN. Inspect it manually.`);
      }
    }

    const missingCustomers = customers.filter(
      (user) => !byEmail.has(user.email),
    );

    const missingAdmins = admins.filter(
      (user) => !byEmail.has(user.email),
    );

    const [customerHash, adminHash] = await Promise.all([
      missingCustomers.length
        ? argon2.hash(customerPassword)
        : Promise.resolve(null),

      missingAdmins.length
        ? argon2.hash(adminPassword)
        : Promise.resolve(null),
    ]);

    const now = new Date();
    const makeRows = (
      users: typeof customers,
      roleId: number,
      password: string | null,
    ) => {
      if (!users.length) return [];
      if (password === null) throw new Error('Missing password hash');
      return users.map((user) => ({
        ...user,
        password,
        role_id: roleId,
        status: 'ACTIVE',
        email_verified_at: now,
        created_at: now,
        updated_at: now,
      }));
    };
    const rows = [
      ...makeRows(missingCustomers, customerRole.id, customerHash),
      ...makeRows(missingAdmins, adminRole.id, adminHash),
    ];
    if (rows.length) await context.bulkInsert('users', rows, { transaction });
    console.log(`Accounts seeder: inserted ${missingCustomers.length} customer(s) and ${missingAdmins.length} admin(s). Existing accounts preserved.`);
  });
}

export async function down({ context }: SeederContext): Promise<void> {
  await context.sequelize.transaction(async (transaction) => {
    await context.bulkDelete(
      'users',
      { email: [...customers, ...admins].map((user) => user.email) },
      { transaction },
    );
  });
}
