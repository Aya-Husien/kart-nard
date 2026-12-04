import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { createConnection } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { Module, ValidationPipe } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { CronTime } from 'cron';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Queue } from 'bullmq';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { AppModule } from '../src/app.module.js';
import { configureSession } from '../src/config/session.config.js';
import { isolatedOtpTestDatabase, otpTestQueueOptions } from '../src/modules/auth/otp/otp.config.js';
import { QueueModule } from '../src/modules/infrastructure/queue/queue.module.js';
import { QUEUES } from '../src/modules/infrastructure/queue/queue.constants.js';
import { REMINDER_QUEUE, REMINDER_RECOVERY, REMINDER_SCAN, type ReminderJob } from '../src/modules/rental-reminders/reminder.config.js';
import { startReminderSmtpSink } from './helpers/reminder-smtp-sink.js';

const database = isolatedOtpTestDatabase();
if (!database) throw new Error('Run using the unified isolated E2E runner');
const testRedis = otpTestQueueOptions(database);
// Do not connect unrelated app workers to the local development queues.
@Module({ imports: [BullModule.forRoot({ ...testRedis, prefix: `kart-nard-reminder-app-${database}` }),
  BullModule.registerQueue({ name: QUEUES.CAFE_RESERVATIONS })], exports: [BullModule] })
class IsolatedQueueModule {}
const marker = `reminder-${randomUUID()}`;
const email = `${marker}@example.com`;
let app: NestExpressApplication | undefined;
let sink: Awaited<ReturnType<typeof startReminderSmtpSink>> | undefined;
let db: Sequelize;
let queue: Queue<ReminderJob>;
let scheduler: SchedulerRegistry;
let base: string;
let admin: string;
let userId: number | undefined;
let gameId: number | undefined;

async function sql<T extends object>(statement: string, bind: Record<string, string | number> = {}): Promise<T[]> {
  return db.query<T>(statement, { bind, type: QueryTypes.SELECT });
}
async function until(check: () => boolean | Promise<boolean>, description: string) {
  const deadline = Date.now()+20_000;
  do { if (await check()) return; await sleep(100); } while (Date.now()<deadline);
  throw new Error(`Timed out: ${description}`);
}
async function request(path: string, method: string, body: object, cookie?: string) {
  const headers: Record<string, string> = { 'X-CSRF-Protection': '1', 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(`${base}/api/v1${path}`, { method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
  await response.body?.cancel();
  return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0] };
}
async function fixture(status: 'CONFIRMED' | 'DELIVERED' | 'PENDING', start: number, returned = false) {
  if (!userId || !gameId) throw new Error('Fixtures unavailable');
  const [order] = await sql<{ id: number }>(`INSERT INTO orders(user_id,address_snapshot,order_type,status,total_amount,created_at,updated_at)
    VALUES ($userId,$marker,'RENTAL','PENDING',5,now(),now()) RETURNING id`, { userId, marker });
  const [item] = await sql<{ id: number }>(`INSERT INTO order_items(order_id,game_id,quantity,unit_price,item_type,rental_duration,requested_start_date,requested_end_date,subtotal,status)
    VALUES ($orderId,$gameId,1,2.50,'RENTAL',2,(now() AT TIME ZONE 'Asia/Damascus')::date+$start::int,
      (now() AT TIME ZONE 'Asia/Damascus')::date+$start::int+2,5,$status) RETURNING id`, { orderId: order!.id, gameId, start, status });
  if (status === 'DELIVERED') await sql(`INSERT INTO rentals(order_item_id,start_date,due_date,actual_return_date)
    VALUES ($id,now()-interval '1 day',((now() AT TIME ZONE 'Asia/Damascus')::date+1+time '12:00') AT TIME ZONE 'Asia/Damascus',
      CASE WHEN $returned::int=1 THEN now() ELSE NULL END) RETURNING id`, { id: item!.id, returned: returned ? 1 : 0 });
  return { orderId: order!.id, id: item!.id };
}
async function states(id: number) {
  return sql<{ kind: string; state: string; attempts: number }>('SELECT kind,state,attempts FROM rental_reminder_outbox WHERE order_item_id=$id ORDER BY kind', { id });
}
function change(item: { orderId: number; id: number }) {
  return request(`/admin/orders/${item.orderId}/items/${item.id}/status`, 'PATCH', { status: 'DELIVERING' }, admin);
}

beforeAll(async () => {
  await new Promise<void>((resolve, reject) => {
    const socket = createConnection({ host: testRedis.connection.host, port: testRedis.connection.port });
    socket.setTimeout(3000);
    socket.once('connect', () => { socket.destroy(); resolve(); });
    socket.once('timeout', () => { socket.destroy(); reject(new Error('Local test Redis unavailable')); });
    socket.once('error', () => { socket.destroy(); reject(new Error('Local test Redis unavailable')); });
  });
  sink = await startReminderSmtpSink();
  vi.stubEnv('RENTAL_REMINDER_E2E', 'YES');
  vi.stubEnv('RENTAL_REMINDER_E2E_SMTP_PORT', String(sink.port));
  const module = await Test.createTestingModule({ imports: [AppModule] }).overrideModule(QueueModule).useModule(IsolatedQueueModule).compile();
  app = module.createNestApplication<NestExpressApplication>();
  app.setGlobalPrefix('api/v1'); configureSession(app);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  db = module.get(Sequelize);
  const [target] = await sql<{ name: string }>('SELECT current_database() AS name');
  if (target?.name !== database) throw new Error('Unexpected database');
  await app.listen(0, '127.0.0.1'); base = await app.getUrl();
  queue = module.get<Queue<ReminderJob>>(getQueueToken(REMINDER_QUEUE));
  scheduler = module.get(SchedulerRegistry);
  const login = await request('/auth/login', 'POST', { email: process.env.ORDERS_TEST_ADMIN_EMAIL, password: process.env.ORDERS_TEST_ADMIN_PASSWORD });
  expect([200,201]).toContain(login.status);
  if (!login.cookie) throw new Error('Admin session missing'); admin = login.cookie;
  const [user] = await sql<{ id: number }>(`INSERT INTO users(name,email,password,phone,role_id,status,email_verified_at,created_at,updated_at)
    SELECT 'Reminder test',$email,password,'+963911998877',role_id,'ACTIVE',now(),now(),now() FROM users WHERE email=$seed RETURNING id`,
    { email, seed: process.env.ORDERS_TEST_CUSTOMER_EMAIL ?? '' });
  userId = user?.id;
  const [game] = await sql<{ id: number }>(`INSERT INTO games(name,description,category_id,purchase_price,rental_price_per_day,stock_quantity,rented_quantity,status,min_age,level_game,min_players,max_players,play_duration_minutes,subscription_tier,created_at,updated_at)
    SELECT $marker,'Reminder fixture',id,25,2.50,100,0,'ACTIVE',8,'EASY',1,4,30,'A',now(),now() FROM categories ORDER BY id LIMIT 1 RETURNING id`, { marker });
  gameId = game?.id;
  expect(userId).toBeDefined(); expect(gameId).toBeDefined();
  await scheduler.getCronJob(REMINDER_SCAN).stop();
  await scheduler.getCronJob(REMINDER_RECOVERY).stop();
}, 40_000);

afterAll(async () => {
  try {
    if (app) {
      await scheduler?.getCronJob(REMINDER_SCAN).stop();
      await scheduler?.getCronJob(REMINDER_RECOVERY).stop();
      await app.close();
    }
  } finally {
    try {
      // Application connection is closed; use the same verified isolated URL for cleanup.
      if (userId) {
        const cleanup = new Sequelize(process.env.DATABASE_URL!, { logging: false });
        try {
          const [target] = await cleanup.query<{ name: string }>('SELECT current_database() AS name', { type: QueryTypes.SELECT });
          if (target?.name !== database) throw new Error('Unexpected cleanup database');
          await cleanup.transaction(async (transaction) => {
            const bind = { userId: userId!, marker };
            await cleanup.query('DELETE FROM rentals WHERE order_item_id IN (SELECT i.id FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.user_id=$userId AND o.address_snapshot=$marker)', { bind, transaction });
            await cleanup.query('DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id=$userId AND address_snapshot=$marker)', { bind, transaction });
            await cleanup.query('DELETE FROM orders WHERE user_id=$userId AND address_snapshot=$marker', { bind, transaction });
            await cleanup.query('DELETE FROM users WHERE id=$userId', { bind: { userId }, transaction });
            if (gameId) await cleanup.query('DELETE FROM games WHERE id=$gameId AND name=$marker', { bind: { gameId, marker }, transaction });
          });
        } finally { await cleanup.close(); }
      }
    } finally { await sink?.close(); vi.unstubAllEnvs(); }
  }
}, 30_000);

describe('Rental reminders | real HTTP, cron, PostgreSQL, Redis and SMTP', () => {
  it('sends DELIVERING after commit, even with recovery stopped; repeated status does not duplicate', async () => {
    const item = await fixture('CONFIRMED', 0);
    const before = sink!.messages.get(email)?.length ?? 0;
    expect((await change(item)).status).toBe(200);
    await until(async () => (await states(item.id))[0]?.state === 'SENT', 'delivery event');
    expect(sink!.messages.get(email)?.[before]).toContain('Your game is on the way');
    expect((await change(item)).status).toBe(200);
    expect(await states(item.id)).toEqual([{ kind: 'DELIVERING', state: 'SENT', attempts: 1 }]);
    expect(sink!.messages.get(email)).toHaveLength(before+1);
  }, 30_000);

  it('rolls back the status and does not send if the transactional notification insert fails', async () => {
    const item = await fixture('CONFIRMED', 0);
    const name = `reminder_fail_${randomUUID().replaceAll('-', '')}`;
    const before = sink!.messages.get(email)?.length ?? 0;
    // Identifier and item ID are generated by the isolated test, never client input.
    if (!Number.isSafeInteger(item.id)) throw new Error('Invalid test item ID');
    await db.query(`CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.order_item_id=${item.id} THEN RAISE EXCEPTION 'Intentional reminder persistence failure'; END IF; RETURN NEW; END; $$;
      CREATE TRIGGER ${name} BEFORE INSERT ON rental_reminder_outbox FOR EACH ROW EXECUTE FUNCTION ${name}()`);
    try {
      expect((await change(item)).status).toBe(500);
      expect(await sql('SELECT status FROM order_items WHERE id=$id', { id: item.id })).toEqual([{ status: 'CONFIRMED' }]);
      expect(await states(item.id)).toEqual([]);
      expect(sink!.messages.get(email)?.length ?? 0).toBe(before);
    } finally { await db.query(`DROP TRIGGER ${name} ON rental_reminder_outbox; DROP FUNCTION ${name}()`); }
  }, 30_000);

  it('recovers a failed immediate enqueue via a real cron tick and retries transient SMTP failure', async () => {
    const item = await fixture('CONFIRMED', 0);
    const failure = vi.spyOn(queue, 'add').mockRejectedValueOnce(new Error('Intentional Redis producer failure'));
    const recovery = scheduler.getCronJob(REMINDER_RECOVERY);
    expect(recovery.cronTime.source).toBe('0 * * * * *');
    try {
      expect((await change(item)).status).toBe(200);
      await until(() => failure.mock.calls.length > 0, 'producer attempted');
      expect((await states(item.id))[0]?.state).toBe('PENDING');
      sink!.failOnce.add(email);
      recovery.setTime(new CronTime('*/1 * * * * *'));
      recovery.start();
      await until(async () => (await states(item.id))[0]?.state === 'SENT', 'recovered email');
      expect(await states(item.id)).toEqual([{ kind: 'DELIVERING', state: 'SENT', attempts: 2 }]);
    } finally { await recovery.stop(); failure.mockRestore(); }
  }, 30_000);

  it('daily cron selects confirmed pickups and actual outstanding due dates, excludes pending/returned and deduplicates', async () => {
    const pickup = await fixture('CONFIRMED', 1);
    const due = await fixture('DELIVERED', -2); // Requested end is today; actual rental due date is tomorrow.
    const pending = await fixture('PENDING', 1);
    const returned = await fixture('DELIVERED', -1, true);
    const daily = scheduler.getCronJob(REMINDER_SCAN);
    expect(daily.cronTime.source).toBe('0 0 9 * * *');
    const before = sink!.messages.get(email)?.length ?? 0;
    try {
      daily.setTime(new CronTime('*/1 * * * * *', 'Asia/Damascus')); daily.start();
      await until(async () => (await states(pickup.id))[0]?.state === 'SENT' && (await states(due.id))[0]?.state === 'SENT', 'daily emails');
      await sleep(1200); // Let the real scheduler tick again to exercise the unique constraint.
      expect(await states(pickup.id)).toEqual([{ kind: 'PICKUP', state: 'SENT', attempts: 1 }]);
      expect(await states(due.id)).toEqual([{ kind: 'RETURN', state: 'SENT', attempts: 1 }]);
      expect(await states(pending.id)).toEqual([]); expect(await states(returned.id)).toEqual([]);
      expect(sink!.messages.get(email)).toHaveLength(before+2);
    } finally { await daily.stop(); }
  }, 30_000);
});
