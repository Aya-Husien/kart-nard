import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { relative, resolve, sep } from 'node:path';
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
let uploadsDir;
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

// Discover ordinary E2E files without including unit tests or the separate Node SQL test.
function discoverE2e(directory) {
  const dir = resolve(root, directory);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.e2e-spec.ts'))
    .map((entry) => relative(root, resolve(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
}

// Test-only roles and accounts: independent of changes to the application's seeders.
async function seedTestAccounts(testUrl, env) {
  assert(/^kart_nard_orders_[0-9a-f]{12}_test$/.test(databaseName),
    'Refusing to seed accounts outside the newly created test database.');
  const accounts = [
    { name: 'Orders Test Customer A', email: env.ORDERS_TEST_CUSTOMER_EMAIL,
      phone: '+963911999001', role: 'CUSTOMER', password: env.SEED_CUSTOMER_PASSWORD },
    { name: 'Orders Test Customer B', email: env.ORDERS_TEST_OTHER_EMAIL,
      phone: '+963911999002', role: 'CUSTOMER', password: env.SEED_CUSTOMER_PASSWORD },
    { name: 'Orders Test Admin', email: env.ORDERS_TEST_ADMIN_EMAIL,
      phone: '+963911999003', role: 'ADMIN', password: env.ORDERS_TEST_ADMIN_PASSWORD },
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
  const args = process.argv.slice(2);
  const modes = ['--orders-only', '--coupons-only', '--app-only', '--without-orders'];
  assert(args.length <= 1 && args.every((a) => modes.includes(a)),
    'Usage: npm run test:e2e [-- --orders-only | --coupons-only | --app-only | --without-orders]');
  const mode = args[0];
  const runApp = !mode || mode === '--app-only' || mode === '--without-orders';
  const runOrders = !mode || mode === '--orders-only';
  const runCoupons = !mode || mode === '--coupons-only' || mode === '--without-orders';

  const envFile = resolve(root, '.env');
  const isCI = process.env.CI === 'true';
  assert(isCI || existsSync(envFile), 'Create your usual development .env first.');
  // In CI use the supplied environment; locally use the actual .env, not a stale shell URL.
  const settings = isCI ? { ...process.env } : dotenv.parse(readFileSync(envFile));
  assert(settings.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'production',
    'Do not run this integration suite in production.');
  assert(settings.DATABASE_URL, 'DATABASE_URL is missing in the test environment.');
  const source = new URL(settings.DATABASE_URL);
  assert(['postgres:', 'postgresql:'].includes(source.protocol) && localHosts.has(source.hostname),
    'Use a local PostgreSQL DATABASE_URL.');
  assert(source.pathname.length > 1, 'DATABASE_URL must include a database name.');
  // Avoid query-string connection overrides. The ordinary local URL needs no options.
  assert([...source.searchParams.keys()].every((key) => key === 'sslmode'),
    'Use a plain local PostgreSQL DATABASE_URL (only sslmode is allowed as a query option).');

  const paths = {
    nest: 'node_modules/@nestjs/cli/bin/nest.js',
    sequelize: 'node_modules/sequelize-cli/lib/sequelize',
    vitest: 'node_modules/vitest/vitest.mjs',
    seeder: 'database/seeder.ts',
    config: '.sequelizerc.cjs',
    orders: 'test/orders.integration.e2e-spec.ts',
    coupons: 'test/coupons.integration.e2e-spec.ts',
    couponSql: 'test/coupons.integration.test.ts',
    vitestConfig: 'vitest.config.e2e.ts',
  };
  const ordinary = [...discoverE2e('test'), ...discoverE2e('src')]
    .filter((file) => file !== paths.orders && file !== paths.coupons);
  assert(!runApp || ordinary.length > 0, 'No ordinary E2E test files found.');
  const required = [paths.nest, paths.sequelize, paths.vitest, paths.seeder, paths.config, paths.vitestConfig,
    ...(runOrders ? [paths.orders] : []), ...(runCoupons ? [paths.coupons, paths.couponSql] : [])];
  for (const file of required) {
    assert(existsSync(resolve(root, file)), `Missing ${file}. Check your project files and installed dependencies.`);
  }

  // Fresh database for each invocation. Preserve this naming convention: coupon cron and E2E guards require it.
  databaseName = `kart_nard_orders_${randomBytes(6).toString('hex')}_test`;
  const testUrl = new URL(source.href);
  testUrl.pathname = `/${databaseName}`;
  const maintenanceUrl = new URL(source.href);
  maintenanceUrl.pathname = '/postgres';
  const port = await freePort();
  const apiUrl = `http://127.0.0.1:${port}/api/v1`;
  uploadsDir = mkdtempSync(resolve(tmpdir(), 'kart-nard-e2e-'));
  const env = {
    ...process.env,
    ...settings,
    NODE_ENV: 'development', // coupon E2E and its accelerated cron require development
    DATABASE_URL: testUrl.href,
    COUPONS_TEST_DATABASE_URL: testUrl.href,
    PORT: String(port),
    ORDERS_TEST_API_URL: apiUrl,
    ORDERS_TEST_CONFIRM: 'YES',
    COUPON_JOB_ENABLED: 'false',
    COUPONS_E2E_CRON: 'false',
    // Never use real accounts, secrets, SMTP credentials or upload paths for tests.
    SEED_CUSTOMER_PASSWORD: `E2e!${randomBytes(16).toString('hex')}`,
    ORDERS_TEST_ADMIN_PASSWORD: `E2e!${randomBytes(16).toString('hex')}`,
    SESSION_SECRET: randomBytes(32).toString('hex'),
    OTP_SECRET: randomBytes(32).toString('hex'),
    JWT_SECRET: randomBytes(32).toString('hex'),
    SKIP_EMAIL_VERIFICATION: 'true',
    FRONTEND_ORIGIN: 'http://localhost:5173',
    TRUST_PROXY: '0',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: '1',
    SMTP_SECURE: 'false',
    SMTP_USER: 'e2e@example.com',
    SMTP_PASS: 'e2e-not-a-real-password',
    MAIL_FROM: 'e2e@example.com',
    UPLOADS_DIR: uploadsDir,
    MEDIA_BASE_URL: `http://127.0.0.1:${port}/uploads`,
    ORDERS_TEST_CUSTOMER_EMAIL: `a-${databaseName}@example.com`,
    ORDERS_TEST_OTHER_EMAIL: `b-${databaseName}@example.com`,
    ORDERS_TEST_ADMIN_EMAIL: `admin-${databaseName}@example.com`,
  };
  // dotenv/config must never override the injected isolated URL with the development .env.
  for (const key of ['DOTENV_CONFIG_OVERRIDE', 'DOTENV_CONFIG_PATH', 'DOTENV_CONFIG_ENCODING', 'DOTENV_CONFIG_DEBUG']) {
    delete env[key];
  }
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
  let hasLoyaltyColumn = false;
  const schema = new pg.Client({ connectionString: testUrl.href, connectionTimeoutMillis: 10_000 });
  try {
    await schema.connect();
    const result = await schema.query(`SELECT to_regclass('public.orders') IS NOT NULL AS orders,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public'
      AND table_name='order_items' AND column_name='requested_period') AS booking,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public'
      AND table_name='orders' AND column_name='loyalty_user_coupon_id') AS loyalty`);
    assert(result.rows[0]?.orders && result.rows[0]?.booking,
      'Expected booking schema missing from test database. Check migration config uses DATABASE_URL.');
    // Defer this specific schema check until the coupon HTTP phase. Other suites can still run.
    hasLoyaltyColumn = result.rows[0]?.loyalty === true;
  } finally { await schema.end(); }

  assert(!interrupted, 'Interrupted.');
  console.log('\n== Create test roles and accounts');
  await seedTestAccounts(testUrl, env);
  await step('Seed categories', ['--import', 'tsx', paths.seeder, 'categories'], env);

  const vitestArgs = [paths.vitest, 'run', '--config', paths.vitestConfig, '--reporter=verbose'];
  async function runSuite(label, file, suiteEnv) {
    assert(!interrupted, 'Interrupted.');
    console.log(`\n== Start temporary API: ${label}`);
    server = nodeProcess([entry], suiteEnv);
    const state = { error: null };
    server.on('error', (error) => { state.error = error; });
    try {
      await waitForServer(server, apiUrl, state);
      await step(label, [...vitestArgs, file], suiteEnv);
    } finally {
      await stop(server);
      server = undefined;
    }
  }
  // The smoke/ordinary suites create their own Nest app where needed. No external API required.
  if (runApp) await step('App and ordinary E2E', [...vitestArgs, ...ordinary], { ...env, NODE_ENV: 'test' });

  // This is an existing node:test suite, not a Vitest spec. Supply the SAME isolated URL;
  // otherwise its existing skip condition would silently skip it.
  if (runCoupons) await step('Coupons SQL integration (node:test)',
    ['--import', 'tsx', '--test', paths.couponSql], env);

  // Orders fixtures must not earn loyalty rewards. Run their API with the job disabled.
  if (runOrders) await runSuite('Orders integration', paths.orders, env);

  if (runCoupons) {
    assert(hasLoyaltyColumn,
      'Coupon HTTP E2E blocked: orders.loyalty_user_coupon_id is missing after migrations. Restore the actual loyalty migration from the project; do not edit the tests.');
    // The coupon suite requires a clean orders table. Orders' afterAll normally removes its own fixtures.
    const check = new pg.Client({ connectionString: testUrl.href, connectionTimeoutMillis: 10_000 });
    try {
      await check.connect();
      const result = await check.query('SELECT count(*)::int AS count FROM orders');
      assert(result.rows[0]?.count === 0, 'Coupon HTTP E2E requires an empty orders table. Earlier suite left data; no automatic deletion performed.');
    } finally { await check.end(); }
    await runSuite('Coupons integration (real cron every 2 seconds)', paths.coupons,
      { ...env, COUPON_JOB_ENABLED: 'true', COUPONS_E2E_CRON: 'true' });
  }
  console.log('\nAll selected E2E/integration suites passed.');
}

try {
  await main();
} catch (error) {
  // Never print the connection URL or full error object with connection options.
  console.error(`\nIntegration failed: ${error.message}`);
  process.exitCode = interrupted ? 130 : 1;
} finally {
  await stop(server);
  if (uploadsDir) {
    try { rmSync(uploadsDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
    catch (error) { console.warn(`Could not remove temporary test uploads: ${error.message}`); }
  }
  if (databaseName) console.log(`\nTest database name: ${databaseName}. If created, it is retained for inspection.`);
  console.log('Test server stopped (if started). Your .env was not changed.');
  process.removeListener('SIGINT', interrupt);
  process.removeListener('SIGTERM', interrupt);
}
