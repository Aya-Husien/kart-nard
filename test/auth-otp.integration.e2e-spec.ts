import { randomUUID } from 'node:crypto';
import { createConnection } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { ScheduleModule, SchedulerRegistry } from '@nestjs/schedule';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Queue } from 'bullmq';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { CoreModule } from '../src/core.module.js';
import { AuthModule } from '../src/modules/auth/auth.module.js';
import { configureSession } from '../src/config/session.config.js';
import { ResponseInterceptor } from '../src/common/interceptors/response.interceptor.js';
import { isolatedOtpTestDatabase, otpTestQueueOptions, OTP_QUEUE } from '../src/modules/auth/otp/otp.config.js';
import { OtpDeliveryService } from '../src/modules/auth/otp/otp-delivery.service.js';
import { startOtpSmtpSink } from './helpers/otp-smtp-sink.js';

// Ordinary E2E suite: it creates its own real Nest HTTP app, as the unified runner expects.
// No full AppModule, to avoid running unrelated feature workers in this suite.
const database = isolatedOtpTestDatabase();
if (!database) throw new Error('Run via npm run test:e2e; isolated test database required');
const queueOptions = otpTestQueueOptions(database);
const password = 'OtpE2e!Password123';
const oldSmtpPort = process.env.OTP_E2E_SMTP_PORT;
let sink: Awaited<ReturnType<typeof startOtpSmtpSink>>;
let app: NestExpressApplication | undefined;
let base: string;
let db: Sequelize;
let queue: Queue;
let email: string;
let ownedEmail: string | undefined;

async function call(method: string, route: string, body?: unknown, cookie?: string) {
  const headers: Record<string, string> = { 'X-CSRF-Protection': '1', 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const reply = await fetch(`${base}/api/v1/auth/${route}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10_000),
  });
  await reply.body?.cancel();
  return { status: reply.status, cookie: reply.headers.get('set-cookie')?.split(';')[0] };
}

async function sql<T extends object>(statement: string, bind: Record<string, string | number> = {}): Promise<T[]> {
  return db.query<T>(statement, { bind, type: QueryTypes.SELECT });
}

async function rows() {
  return sql<{ id: number; code_hash: string; created_at: Date; expires_at: Date; attempts: number; invalidated_at: Date | null; delivery_payload: string | null }>(`
    SELECT c.id,c.code_hash,c.created_at,c.expires_at,c.attempts,c.invalidated_at,c.delivery_payload
    FROM verification_codes c JOIN users u ON u.id=c.user_id WHERE u.email=$email ORDER BY c.id`, { email });
}

async function account() {
  const [user] = await sql<{ status: string; email_verified_at: Date | null }>(
    'SELECT status, email_verified_at FROM users WHERE email=$email', { email },
  );
  return user;
}

async function until<T>(check: () => T | Promise<T>, description: string, timeout = 20_000): Promise<T> {
  const deadline = Date.now() + timeout;
  do {
    const result = await check();
    if (result) return result;
    await sleep(100);
  } while (Date.now() < deadline);
  throw new Error(`Timeout: ${description}`);
}

async function received(index = 0): Promise<string> {
  return until(() => sink.messages.get(email)?.[index], 'OTP SMTP acceptance').then((value) => {
    if (!value) throw new Error('Missing OTP');
    return value;
  });
}

async function register() {
  const phone = '0991234567';
  const res = await call('POST', 'register', { name: 'OTP integration', email, password, phone });
  if (res.status === 201) ownedEmail = email;
  expect(res.status).toBe(201);
  expect(res.cookie).toBeUndefined();
  expect(await account()).toEqual({ status: 'INACTIVE', email_verified_at: null });
}

async function ageCode(expired: boolean) {
  await sql(`UPDATE verification_codes SET created_at=now()-interval '${expired ? '16 minutes' : '61 seconds'}'
    ${expired ? ", expires_at=now()-interval '1 minute'" : ''}
    WHERE user_id=(SELECT id FROM users WHERE email=$email) AND invalidated_at IS NULL RETURNING id`, { email });
}

beforeAll(async () => {
  // Fail promptly if Redis is unavailable rather than starting an app with hanging workers.
  await new Promise<void>((resolve, reject) => {
    const socket = createConnection({ host: queueOptions.connection.host, port: queueOptions.connection.port });
    socket.setTimeout(3000);
    socket.once('connect', () => { socket.destroy(); resolve(); });
    socket.once('timeout', () => { socket.destroy(); reject(new Error('Local test Redis is unavailable')); });
    socket.once('error', () => { socket.destroy(); reject(new Error('Local test Redis is unavailable')); });
  });
  sink = await startOtpSmtpSink();
  process.env.OTP_E2E_SMTP_PORT = String(sink.port);
});

afterAll(async () => {
  try { await sink?.close(); } finally {
    if (oldSmtpPort === undefined) delete process.env.OTP_E2E_SMTP_PORT;
    else process.env.OTP_E2E_SMTP_PORT = oldSmtpPort;
  }
});

beforeEach(async () => {
  email = `otp-${randomUUID()}@example.com`;
  ownedEmail = undefined;
  const module = await Test.createTestingModule({ imports: [CoreModule, ScheduleModule.forRoot(), BullModule.forRoot(queueOptions), AuthModule] }).compile();
  app = module.createNestApplication<NestExpressApplication>();
  app.setGlobalPrefix('api/v1');
  configureSession(app);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalInterceptors(new ResponseInterceptor());
  db = module.get(Sequelize);
  queue = module.get<Queue>(getQueueToken(OTP_QUEUE));
  const [target] = await sql<{ name: string }>('SELECT current_database() AS name');
  if (target?.name !== database) throw new Error('Unexpected OTP integration database');
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  await Promise.race([queue.waitUntilReady(), sleep(5_000, undefined, { ref: false }).then(() => { throw new Error('Local test Redis is not ready'); })]);
});

afterEach(async () => {
  try {
    if (ownedEmail) {
      // Delete only this test's own unique account (FK cascades verification rows).
      await sql('DELETE FROM users WHERE email=$email RETURNING id', { email: ownedEmail });
    }
  } finally { await app?.close(); app = undefined; }
});

describe('Auth OTP | real HTTP, PostgreSQL, Redis and SMTP', () => {
  it('registers unverified, stores a 15-minute hash, and creates a session only after a real queued email', async () => {
    await app!.get(SchedulerRegistry).getCronJob('otp-email-dispatch').stop();
    await register();
    expect((await call('POST', 'login', { email, password })).status).toBe(403);
    expect((await call('GET', 'me')).status).toBe(401);
    const [code] = await rows();
    expect(code).toBeDefined();
    expect(code!.expires_at.getTime() - code!.created_at.getTime()).toBe(15 * 60_000);
    const otp = await received();
    expect(otp).toMatch(/^\d{6}$/);
    expect(code!.code_hash).not.toBe(otp);
    expect(code!.code_hash).toMatch(/^[a-f0-9]{64}$/);
    await until(async () => (await rows())[0]?.delivery_payload === null, 'encrypted payload removed');
    const reply = await call('POST', 'verify-otp', { email, otp });
    expect(reply.status).toBe(200);
    expect(reply.cookie).toMatch(/^kart_nard\.sid=/);
    expect(await account()).toEqual({ status: 'ACTIVE', email_verified_at: expect.any(Date) });
    expect((await call('GET', 'me', undefined, reply.cookie)).status).toBe(200);
    expect(await rows()).toHaveLength(0);
    expect((await call('POST', 'verify-otp', { email, otp })).status).toBe(400);
    expect((await call('POST', 'login', { email, password })).status).toBe(200);
  });

  it('enforces expiry and resend cooldown; a new OTP differs and only the new one can verify', async () => {
    // Both registration and resend must deliver without scheduled polling.
    await app!.get(SchedulerRegistry).getCronJob('otp-email-dispatch').stop();
    await register();
    const old = await received();
    expect((await call('POST', 'resend-otp', { email })).status).toBe(200);
    expect(await rows()).toHaveLength(1);
    await ageCode(true);
    expect((await call('POST', 'verify-otp', { email, otp: old })).status).toBe(400);
    expect(await account()).toEqual({ status: 'INACTIVE', email_verified_at: null });
    expect((await call('POST', 'resend-otp', { email })).status).toBe(200);
    const fresh = await received(1);
    expect(fresh).not.toBe(old);
    expect(await account()).toEqual({ status: 'INACTIVE', email_verified_at: null });
    expect((await rows())[0]?.invalidated_at).not.toBeNull();
    expect((await call('POST', 'verify-otp', { email, otp: old })).status).toBe(400);
    expect((await call('POST', 'verify-otp', { email, otp: fresh })).status).toBe(200);
    expect(await account()).toEqual({ status: 'ACTIVE', email_verified_at: expect.any(Date) });
  });

  it('recovers a failed immediate enqueue on the real scheduled minute tick', async () => {
    const recovery = app!.get(SchedulerRegistry).getCronJob('otp-email-dispatch');
    expect(recovery.cronTime.source).toBe('0 * * * * *');
    await recovery.stop();
    // Inject only the producer failure; recovery uses real Redis, worker and SMTP.
    const publish = vi.spyOn(queue, 'add').mockRejectedValueOnce(new Error('Intentional immediate enqueue failure'));
    try {
      await register();
      const [code] = await rows();
      expect(code?.delivery_payload).toBeTruthy();
      expect(publish).toHaveBeenCalledTimes(1);
      expect(await queue.getJob(`otp-${code!.id}`)).toBeUndefined();
      expect(sink.messages.get(email) ?? []).toHaveLength(0);
    } finally {
      publish.mockRestore();
      recovery.start();
    }
    const otp = await until(() => sink.messages.get(email)?.[0], 'real minute recovery and SMTP acceptance', 65_000);
    expect(otp).toMatch(/^\d{6}$/);
    await until(async () => (await rows())[0]?.delivery_payload === null, 'recovered delivery acknowledged');
    expect(sink.attempts.get(email)).toBe(1);
    expect(await rows()).toHaveLength(1);
    expect((await call('POST', 'verify-otp', { email, otp })).status).toBe(200);
  }, 80_000);

  it('persists five failed attempts and blocks the correct code afterwards', async () => {
    await register();
    const otp = await received();
    const wrong = otp === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await call('POST', 'verify-otp', { email, otp: wrong })).status).toBe(400);
    const [code] = await rows();
    expect(code?.attempts).toBe(5);
    expect(await account()).toEqual({ status: 'INACTIVE', email_verified_at: null });
    expect(code?.invalidated_at).not.toBeNull();
    expect((await call('POST', 'verify-otp', { email, otp })).status).toBe(400);
    expect((await call('POST', 'login', { email, password })).status).toBe(403);
  });

  it('serializes simultaneous resends and verification requests', async () => {
    await register();
    await received();
    await ageCode(false);
    const resends = await Promise.all([call('POST', 'resend-otp', { email }), call('POST', 'resend-otp', { email })]);
    expect(resends.map((r) => r.status)).toEqual([200, 200]);
    expect(await rows()).toHaveLength(2);
    const otp = await received(1);
    const verified = await Promise.all([call('POST', 'verify-otp', { email, otp }), call('POST', 'verify-otp', { email, otp })]);
    expect(verified.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 400]);
    expect(verified.filter((r) => r.cookie)).toHaveLength(1);
    expect(await account()).toEqual({ status: 'ACTIVE', email_verified_at: expect.any(Date) });
  });

  it('cannot reactivate a suspended unverified account using a valid OTP or resend', async () => {
    await register();
    const otp = await received();
    await until(async () => (await rows())[0]?.delivery_payload === null, 'delivery acknowledged');
    await ageCode(false);
    await sql("UPDATE users SET status='SUSPENDED' WHERE email=$email RETURNING id", { email });
    const verify = await call('POST', 'verify-otp', { email, otp });
    expect(verify.status).toBe(400);
    expect(verify.cookie).toBeUndefined();
    expect((await call('POST', 'resend-otp', { email })).status).toBe(200);
    expect(await rows()).toHaveLength(1);
    expect(await account()).toEqual({ status: 'SUSPENDED', email_verified_at: null });
    expect((await call('POST', 'login', { email, password })).status).toBe(403);
  });

  it('does not deliver a queued OTP after the account is suspended', async () => {
    await queue.pause();
    try {
      await register();
      const [code] = await rows();
      if (!code) throw new Error('Missing verification row');
      const jobId = `otp-${code.id}`;
      await until(() => queue.getJob(jobId), 'queued OTP');
      await sql("UPDATE users SET status='SUSPENDED' WHERE email=$email RETURNING id", { email });
      await queue.resume();
      await until(async () => !(await queue.getJob(jobId)), 'suspended job discarded');
      expect(sink.messages.get(email) ?? []).toHaveLength(0);
      expect(sink.attempts.get(email) ?? 0).toBe(0);
      expect(await account()).toEqual({ status: 'SUSPENDED', email_verified_at: null });
    } finally { await queue.resume(); }
  });

  it('does not reactivate an already verified inactive account through OTP', async () => {
    await register();
    const otp = await received();
    expect((await call('POST', 'verify-otp', { email, otp })).status).toBe(200);
    await sql("UPDATE users SET status='INACTIVE' WHERE email=$email RETURNING id", { email });
    const verify = await call('POST', 'verify-otp', { email, otp });
    expect(verify.status).toBe(400);
    expect(verify.cookie).toBeUndefined();
    expect((await call('POST', 'resend-otp', { email })).status).toBe(200);
    expect(await rows()).toHaveLength(0);
    expect(await account()).toEqual({ status: 'INACTIVE', email_verified_at: expect.any(Date) });
    expect((await call('POST', 'login', { email, password })).status).toBe(403);
  });

  it('allows legacy active but unverified accounts to complete verification', async () => {
    await register();
    const old = await received();
    await until(async () => (await rows())[0]?.delivery_payload === null, 'delivery acknowledged');
    await sql("UPDATE users SET status='ACTIVE' WHERE email=$email RETURNING id", { email });
    expect((await call('POST', 'login', { email, password })).status).toBe(403);
    await ageCode(false);
    expect((await call('POST', 'resend-otp', { email })).status).toBe(200);
    const fresh = await received(1);
    expect(fresh).not.toBe(old);
    expect((await call('POST', 'verify-otp', { email, otp: fresh })).status).toBe(200);
    expect(await account()).toEqual({ status: 'ACTIVE', email_verified_at: expect.any(Date) });
  });

  it('retries a transient SMTP error through the real worker without creating another code', async () => {
    sink.failOnce.add(email);
    await register();
    await received();
    expect(sink.attempts.get(email)).toBe(2);
    expect(await rows()).toHaveLength(1);
    await until(async () => (await rows())[0]?.delivery_payload === null, 'delivery acknowledged');
  });

  it('does not send an expired queued OTP even if Redis already has the job', async () => {
    await queue.pause();
    try {
      await register();
      const [code] = await rows();
      if (!code) throw new Error('Missing verification row');
      const jobId = `otp-${code.id}`;
      await until(() => queue.getJob(jobId), 'queued OTP');
      await ageCode(true);
      await queue.resume();
      await until(async () => !(await queue.getJob(jobId)), 'expired job discarded');
      expect(sink.messages.get(email) ?? []).toHaveLength(0);
      expect(sink.attempts.get(email) ?? 0).toBe(0);
    } finally { await queue.resume(); }
  });

  it('rejects duplicate registration and invalid DTOs', async () => {
    await register();
    const duplicate = await call('POST', 'register', { name: 'OTP integration', email, password, phone: '0991234567' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.cookie).toBeUndefined();
    expect((await call('POST', 'verify-otp', { email, otp: '12' })).status).toBe(400);
    expect(await rows()).toHaveLength(1);
  });

  it('rolls back registration when inserting the OTP delivery record fails', async () => {
    // Scoped to the runner-created DB and this suite's sequential application instance.
    // Unique SQL identifiers are generated by the test, never from HTTP input.
    const suffix = randomUUID().replaceAll('-', '');
    const functionName = `otp_e2e_fail_${suffix}`;
    const triggerName = `otp_e2e_trigger_${suffix}`;
    await db.query(`CREATE FUNCTION ${functionName}() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Intentional OTP persistence failure'; END; $$`);
    try {
      await db.query(`CREATE TRIGGER ${triggerName} BEFORE INSERT ON verification_codes
        FOR EACH ROW EXECUTE FUNCTION ${functionName}()`);
      try {
        const response = await call('POST', 'register', { name: 'OTP rollback', email, password, phone: '0991234567' });
        if (response.status === 201) ownedEmail = email;
        expect(response.status).toBe(500);
        expect(response.cookie).toBeUndefined();
        expect(await sql('SELECT id FROM users WHERE email=$email', { email })).toHaveLength(0);
        expect(await rows()).toHaveLength(0);
        expect(sink.messages.get(email) ?? []).toHaveLength(0);
      } finally { await db.query(`DROP TRIGGER ${triggerName} ON verification_codes`); }
    } finally { await db.query(`DROP FUNCTION ${functionName}()`); }
  });

  it('registers the hourly cleanup and deletes expired codes using its real SQL', async () => {
    await register();
    await received();
    const registry = app!.get(SchedulerRegistry);
    expect(registry.doesExist('cron', 'otp-expired-cleanup')).toBe(true);
    const delivery = app!.get(OtpDeliveryService);
    await delivery.cleanupExpired();
    expect(await rows()).toHaveLength(1);
    await ageCode(true);
    await delivery.cleanupExpired();
    expect(await rows()).toHaveLength(0);
  });
});
