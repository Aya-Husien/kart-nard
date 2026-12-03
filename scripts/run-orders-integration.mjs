import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import dotenv from 'dotenv';
import pg from 'pg';
import { hash, argon2id } from 'argon2';

const root = fileURLToPath(new URL('../', import.meta.url));
const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
let activeChild;
let server;
let databaseName;
let interrupted = false;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function nodeProcess(args, env) {
  return spawn(process.execPath, args, {
    cwd: root, env, stdio: 'inherit', windowsHide: true,
  });
}

function waitForExit(child) {
  return new Promise((resolveExit, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolveExit({ code, signal }));
  });
}

async function step(label, args, env) {
  assert(!interrupted, 'Interrupted.');
  console.log(`\n== ${label}`);
  const child = nodeProcess(args, env);
  activeChild = child;
  try {
    const { code, signal } = await waitForExit(child);
    assert(code === 0, `${label} failed (${signal ?? code}).`);
  } finally {
    activeChild = undefined;
  }
}

async function freePort() {
  const listener = createServer();
  return new Promise((resolvePort, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', () => {
      const { port } = listener.address();
      listener.close((error) => error ? reject(error) : resolvePort(port));
    });
  });
}

async function waitForServer(child, url, state) {
  const until = Date.now() + 60_000;
  while (Date.now() < until) {
    assert(!interrupted, 'Interrupted.');
    assert(!state.error, `Test server could not start: ${state.error?.message}`);
    assert(child.exitCode === null && child.signalCode === null,
      'Test server exited. Check the NestJS output above.');
    try {
      // GET is read-only; 404 is fine because we only check HTTP readiness.
      const response = await fetch(`${url}/auth/login`, {
        redirect: 'manual', signal: AbortSignal.timeout(1000),
      });
      await response.body?.cancel();
      if (response.status < 500) return;
    } catch { /* server is not ready yet */ }
    await sleep(500);
  }
  throw new Error('Test server did not become ready. Check that main.ts respects PORT.');
}

async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  const exited = waitForExit(child).catch(() => undefined);
  child.kill('SIGTERM');
  const timer = setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }, 3000);
  timer.unref();
  try { await exited; } finally { clearTimeout(timer); }
}

function interrupt() {
  interrupted = true;
  activeChild?.kill('SIGTERM');
  server?.kill('SIGTERM');
}
process.on('SIGINT', interrupt);
process.on('SIGTERM', interrupt);

// Test-only roles and accounts: independent of changes to the application's seeders.
async function seedTestAccounts(testUrl, env) {
  assert(/^kart_nard_orders_[0-9a-f]{12}_test$/.test(databaseName),
    'Refusing to seed accounts outside the newly created test database.');
  const accounts = [
    {
      name: 'Orders Test Customer A', email: env.ORDERS_TEST_CUSTOMER_EMAIL,
      phone: '+963911999001', role: 'CUSTOMER', password: env.SEED_CUSTOMER_PASSWORD
    },
    {
      name: 'Orders Test Customer B', email: env.ORDERS_TEST_OTHER_EMAIL,
      phone: '+963911999002', role: 'CUSTOMER', password: env.SEED_CUSTOMER_PASSWORD
    },
    {
      name: 'Orders Test Admin', email: env.ORDERS_TEST_ADMIN_EMAIL,
      phone: '+963911999003', role: 'ADMIN', password: env.ORDERS_TEST_ADMIN_PASSWORD
    },
  ];
  assert(new Set(accounts.map((a) => a.email)).size === accounts.length,
    'The two customer emails and admin email must be distinct.');
  assert(accounts.every((a) => a.email === a.email.trim().toLowerCase() && a.email.includes('@') && a.email.length <= 254),
    'Use valid lowercase test emails.');
  assert(accounts.every((a) => a.password?.length >= 8),
    'Test account passwords must contain at least 8 characters.');
  const client = new pg.Client({ connectionString: testUrl.href, connectionTimeoutMillis: 10_000 });
  try {
    await client.connect();
    const target = await client.query('SELECT current_database() AS name');
    assert(target.rows[0]?.name === databaseName, 'Unexpected database for test accounts.');
    const hashes = await Promise.all(accounts.map((a) => hash(a.password, { type: argon2id })));
    await client.query('BEGIN');
    try {
      // The Orders guards require these exact uppercase role names.
      await client.query(`INSERT INTO roles (name, description)
        VALUES ('CUSTOMER', 'Customer account'), ('ADMIN', 'Administrator account')
        ON CONFLICT (name) DO NOTHING`);
      const roles = await client.query("SELECT id, name FROM roles WHERE name IN ('ADMIN', 'CUSTOMER')");
      const roleIds = new Map(roles.rows.map((role) => [role.name, role.id]));
      assert(roleIds.has('ADMIN') && roleIds.has('CUSTOMER'),
        'Required uppercase roles could not be created in the test database. Inspect the roles schema.');
      for (const [i, a] of accounts.entries()) {
        await client.query(`INSERT INTO users
          (name, email, password, phone, role_id, status, email_verified_at, created_at, updated_at)
          VALUES ($1, $2, $3, $4, $5, 'ACTIVE', now(), now(), now())`,
          [a.name, a.email, hashes[i], a.phone, roleIds.get(a.role)]);
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
    console.log('Test roles: ADMIN and CUSTOMER verified.');
    console.log('Test accounts: inserted 2 active verified customers and 1 active verified admin (Argon2id).');
  } finally { await client.end(); }
}

async function main() {
  const envFile = resolve(root, '.env');
  const isCI = process.env.CI === 'true';

  assert(
    isCI || existsSync(envFile),
    'Create your usual development .env first.',
  );

  const settings = isCI
    ? { ...process.env }
    : dotenv.parse(readFileSync(envFile)); 
    assert(settings.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'production',
      'Do not run this integration suite in production.');
  assert(settings.DATABASE_URL, 'DATABASE_URL is missing in .env.');
  assert(settings.SESSION_SECRET, 'SESSION_SECRET is missing in .env.');
  assert(settings.SEED_CUSTOMER_PASSWORD?.length >= 8,
    'SEED_CUSTOMER_PASSWORD must contain at least 8 characters.');
  const source = new URL(settings.DATABASE_URL);
  assert(['postgres:', 'postgresql:'].includes(source.protocol) && localHosts.has(source.hostname),
    'Use a local PostgreSQL DATABASE_URL in .env.');
  assert(source.pathname.length > 1, 'DATABASE_URL must include the development database name.');
  assert(!source.searchParams.has('host') && !source.searchParams.has('hostaddr') &&
    !source.searchParams.has('dbname') && !source.searchParams.has('database') && !source.searchParams.has('service'),
    'DATABASE_URL must not override host or database through query parameters.');

  const paths = {
    nest: 'node_modules/@nestjs/cli/bin/nest.js',
    sequelize: 'node_modules/sequelize-cli/lib/sequelize',
    vitest: 'node_modules/vitest/vitest.mjs',
    seeder: 'database/seeder.ts',
    config: '.sequelizerc.cjs',
    tests: 'test/orders.integration.e2e-spec.ts',
    vitestConfig: 'vitest.orders.integration.config.ts',
  };
  for (const file of Object.values(paths)) {
    assert(existsSync(resolve(root, file)), `Missing ${file}. Run npm ci and check ZIP extraction.`);
  }

  // A new name on every run: no TRUNCATE, DROP, or reuse of a possibly dirty DB.
  databaseName = `kart_nard_orders_${randomBytes(6).toString('hex')}_test`;
  const testUrl = new URL(source.href);
  testUrl.pathname = `/${databaseName}`;
  const maintenanceUrl = new URL(source.href);
  maintenanceUrl.pathname = '/postgres';
  const port = await freePort();
  const apiUrl = `http://127.0.0.1:${port}/api/v1`;
  const env = {
    ...process.env,
    ...settings,
    NODE_ENV: 'development', // use existing Sequelize CLI development configuration
    DATABASE_URL: testUrl.href,
    PORT: String(port),
    ORDERS_TEST_API_URL: apiUrl,
    ORDERS_TEST_CONFIRM: 'YES',
    ORDERS_TEST_ADMIN_PASSWORD: settings.ORDERS_TEST_ADMIN_PASSWORD ?? '12345678',
    ORDERS_TEST_CUSTOMER_EMAIL: settings.ORDERS_TEST_CUSTOMER_EMAIL ?? 'ahmad.khalil@example.com',
    ORDERS_TEST_OTHER_EMAIL: settings.ORDERS_TEST_OTHER_EMAIL ?? 'sara.hassan@example.com',
    ORDERS_TEST_ADMIN_EMAIL: settings.ORDERS_TEST_ADMIN_EMAIL ?? 'ad-a@gmail.com',
  };
  console.log(`Development database: ${decodeURIComponent(source.pathname.slice(1))} (not modified)`);
  console.log(`New isolated database: ${databaseName}`);
  console.log(`Test API: ${apiUrl}`);

  // Compile before creating a database, so compiler failures leave no extra DB.
  await step('Build NestJS', [paths.nest, 'build'], env);
  const entry = ['dist/main.js', 'dist/src/main.js'].find((file) => existsSync(resolve(root, file)));
  assert(entry, 'Compiled NestJS entry point not found (dist/main.js or dist/src/main.js).');
  assert(!interrupted, 'Interrupted.');

  console.log('\n== Create test database');
  const maintenance = new pg.Client({ connectionString: maintenanceUrl.href, connectionTimeoutMillis: 10_000 });
  try {
    await maintenance.connect();
    // Identifier is generated exclusively by this script, not from user input.
    await maintenance.query(`CREATE DATABASE "${databaseName}"`);
  } finally { await maintenance.end(); }
  console.log(`Created ${databaseName}`);

  // Verify the exact target before running the migration and fixture commands.
  const probe = new pg.Client({ connectionString: testUrl.href, connectionTimeoutMillis: 10_000 });
  try {
    await probe.connect();
    const result = await probe.query('SELECT current_database() AS name');
    assert(result.rows[0]?.name === databaseName, 'Unexpected test database connection.');
  } finally { await probe.end(); }

  await step('Run migrations', ['--import', 'tsx', paths.sequelize, '--options-path', paths.config, 'db:migrate'], env);
  // Check that the migration CLI really honored DATABASE_URL before seeding.
  const schema = new pg.Client({ connectionString: testUrl.href, connectionTimeoutMillis: 10_000 });
  try {
    await schema.connect();
    const result = await schema.query(`SELECT to_regclass('public.orders') IS NOT NULL AS orders,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public'
      AND table_name='order_items' AND column_name='requested_period') AS booking`);
    assert(result.rows[0]?.orders && result.rows[0]?.booking,
      'Expected booking schema missing from test database. Check migration config uses DATABASE_URL.');
  } finally { await schema.end(); }

  assert(!interrupted, 'Interrupted.');
  console.log('\n== Create test roles and accounts');
  await seedTestAccounts(testUrl, env);
  await step('Seed categories', ['--import', 'tsx', paths.seeder, 'categories'], env);

  assert(!interrupted, 'Interrupted.');
  console.log('\n== Start temporary test API');
  server = nodeProcess([entry], env);
  const state = { error: null };
  server.on('error', (error) => { state.error = error; });
  await waitForServer(server, apiUrl, state);
  await step('Run all Orders integration tests', [paths.vitest, 'run', '--config', paths.vitestConfig, '--reporter=verbose'], env);
  console.log('\nOrders integration suite passed.');
}

try {
  await main();
} catch (error) {
  // Never print the connection URL or full error object with connection options.
  console.error(`\nOrders integration failed: ${error.message}`);
  process.exitCode = interrupted ? 130 : 1;
} finally {
  await stop(server);
  if (databaseName) console.log(`\nTest database name: ${databaseName}. If created, it is retained for inspection.`);
  console.log('Test server stopped (if started). Your .env was not changed.');
  process.removeListener('SIGINT', interrupt);
  process.removeListener('SIGTERM', interrupt);
}
