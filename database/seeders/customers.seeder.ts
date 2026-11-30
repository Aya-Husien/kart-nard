
import { type QueryInterface, QueryTypes } from 'sequelize';
import * as bcrypt from 'bcrypt';

const customers = [
  {
    name: 'Ahmad Khalil',
    email: 'ahmad.khalil@example.com',
    phone: '+963911000001',
  },
  {
    name: 'Sara Hassan',
    email: 'sara.hassan@example.com',
    phone: '+963911000002',
  },
  {
    name: 'Omar Ali',
    email: 'omar.ali@example.com',
    phone: '+963911000003',
  },
  {
    name: 'Lina Ahmad',
    email: 'lina.ahmad@example.com',
    phone: '+963911000004',
  },
  {
    name: 'Khaled Saleh',
    email: 'khaled.saleh@example.com',
    phone: '+963911000005',
  },
  {
    name: 'Maya Samir',
    email: 'maya.samir@example.com',
    phone: '+963911000006',
  },
  {
    name: 'Yazan Mahmoud',
    email: 'yazan.mahmoud@example.com',
    phone: '+963911000007',
  },
  {
    name: 'Nour Ibrahim',
    email: 'nour.ibrahim@example.com',
    phone: '+963911000008',
  },
];

interface RoleRecord {
  id: number;
}

interface ExistingUser {
  email: string;
}

interface SeederContext {
  context: QueryInterface;
}

export async function up({ context }: SeederContext): Promise<void> {
  const password = process.env.SEED_CUSTOMER_PASSWORD;

  if (!password || password.length < 8) {
    throw new Error(
      'SEED_CUSTOMER_PASSWORD must be provided and contain at least 8 characters.',
    );
  }

  await context.sequelize.transaction(async (transaction) => {
    // الحصول على ID دور customer دون افتراض أن قيمته 1.
    const [customerRole] = await context.sequelize.query<RoleRecord>(
      `SELECT id FROM roles WHERE name = :roleName LIMIT 1`,
      {
        replacements: { roleName: 'customer' },
        type: QueryTypes.SELECT,
        transaction,
      },
    );

    if (!customerRole) {
      throw new Error(
        'Customer role does not exist. Run roles.seeder.ts first.',
      );
    }

    const emails = customers.map((customer) => customer.email);

    const existingUsers = await context.sequelize.query<ExistingUser>(
      `SELECT email FROM users WHERE email IN (:emails)`,
      {
        replacements: { emails },
        type: QueryTypes.SELECT,
        transaction,
      },
    );

    const existingEmails = new Set(
      existingUsers.map((user) => user.email),
    );

    const missingCustomers = customers.filter(
      (customer) => !existingEmails.has(customer.email),
    );

    if (missingCustomers.length === 0) {
      console.log('Customers seeder: all customers already exist.');
      return;
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const now = new Date();

    const rows = missingCustomers.map((customer) => ({
      name: customer.name,
      email: customer.email,
      password: hashedPassword,
      phone: customer.phone,
      role_id: customerRole.id,
      status: 'ACTIVE',
      email_verified_at: now,
      created_at: now,
      updated_at: now,
    }));

    await context.bulkInsert('users', rows, { transaction });

    console.log(
      `Customers seeder: inserted ${rows.length} customer(s).`,
    );
  });
}

export async function down({ context }: SeederContext): Promise<void> {
  await context.sequelize.transaction(async (transaction) => {
    await context.bulkDelete(
      'users',
      {
        email: customers.map((customer) => customer.email),
      },
      { transaction },
    );
  });
}
