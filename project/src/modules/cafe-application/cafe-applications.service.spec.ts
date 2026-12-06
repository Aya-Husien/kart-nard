import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UniqueConstraintError } from 'sequelize';
import { CafeApplicationsService } from './cafe-applications.service.js';

const dto = {
  name: 'Cafe Nour',
  opens_at: '09:00',
  closes_at: '23:00',
  address: 'Damascus, Mazzeh',
  phone: '+963 11 123 4567',
};

const uniqueError = (constraint: string) =>
  new UniqueConstraintError({ parent: { constraint } as any, errors: [] } as any);

const applicationView = (over: Record<string, unknown> = {}) => ({ id: 7, status: 'PENDING', ...dto, ...over });

describe('CafeApplicationsService', () => {
  const tx = { id: 'tx', afterCommit: vi.fn() };
  let calls: string[];
  let repo: Record<string, any>;
  let db: { transaction: any };
  let media: Record<string, any>;
  let cafes: { invalidateListCache: any };
  let service: CafeApplicationsService;

  beforeEach(() => {
    tx.afterCommit.mockClear();
    calls = [];
    repo = {
      userOwnsCafe: vi.fn().mockResolvedValue(false),
      insert: vi.fn().mockImplementation(async () => applicationView()),
      listMine: vi.fn().mockResolvedValue([]),
      listAdmin: vi.fn().mockResolvedValue([]),
      lockById: vi.fn().mockImplementation(async () => (calls.push('lock'), { id: 7, user_id: 3, status: 'PENDING' })),
      userStatus: vi.fn().mockImplementation(async () => (calls.push('userStatus'), 'ACTIVE')),
      createCafeFromApplication: vi.fn().mockImplementation(async () => (calls.push('createCafe'), 55)),
      markApproved: vi.fn().mockImplementation(async () => void calls.push('markApproved')),
      markRejected: vi.fn().mockImplementation(async () => void calls.push('markRejected')),
      findAdmin: vi.fn().mockImplementation(async () => (calls.push('findAdmin'), applicationView({ user_id: 3 }))),
    };
    db = { transaction: vi.fn((_opts: unknown, work: (t: unknown) => unknown) => work(tx)) };
    media = {
      attachMany: vi.fn(),
      findByOwners: vi.fn().mockResolvedValue(new Map()),
      moveOwner: vi.fn(),
    };
    cafes = { invalidateListCache: vi.fn() };
    service = new CafeApplicationsService(db as any, repo as any, media as any, cafes as any);
  });

  describe('submit', () => {
    it('stores the application and returns it', async () => {
      const result = await service.submit(3, dto as any);

      expect(repo.insert).toHaveBeenCalledWith(3, dto);
      expect(result).toMatchObject({ message: 'Cafe application submitted', id: 7, status: 'PENDING' });
    });

    it('rejects identical opening and closing time before touching the database', async () => {
      await expect(service.submit(3, { ...dto, closes_at: '09:00' } as any)).rejects.toMatchObject({
        response: { code: 'INVALID_OPENING_HOURS' },
      });
    });

    it('accepts an overnight cafe (closes before it opens)', async () => {
      await expect(service.submit(3, { ...dto, opens_at: '18:00', closes_at: '02:00' } as any)).resolves.toBeDefined();
    });

    it('rejects a user who already owns a cafe', async () => {
      repo.userOwnsCafe.mockResolvedValue(true);

      await expect(service.submit(3, dto as any)).rejects.toMatchObject({ response: { code: 'CAFE_ALREADY_REGISTERED' } });
      expect(repo.insert).not.toHaveBeenCalled();
    });

    it('turns the one-pending-per-user violation (a double submit race) into a 409', async () => {
      repo.insert.mockRejectedValue(uniqueError('cafe_applications_one_pending_per_user'));

      await expect(service.submit(3, dto as any)).rejects.toMatchObject({
        response: { code: 'APPLICATION_ALREADY_PENDING' },
      });
    });

    it('does not hide unrelated database errors', async () => {
      repo.insert.mockRejectedValue(new Error('connection lost'));

      await expect(service.submit(3, dto as any)).rejects.toThrow('connection lost');
    });
  });

  describe('approve', () => {
    it('locks, checks the applicant, creates the cafe and marks the application, all in one transaction', async () => {
      const result = await service.approve(7, 1);

      expect(calls).toEqual(['lock', 'userStatus', 'createCafe', 'markApproved', 'findAdmin']);
      expect(repo.createCafeFromApplication).toHaveBeenCalledWith(7, tx);
      expect(repo.markApproved).toHaveBeenCalledWith(7, 1, 55, tx);
      expect(result).toMatchObject({ message: 'Cafe application approved', id: 7 });
    });

    it('clears the public cafes list only after the transaction commits', async () => {
      await service.approve(7, 1);

      expect(cafes.invalidateListCache).not.toHaveBeenCalled();
      expect(tx.afterCommit).toHaveBeenCalledTimes(1);
      tx.afterCommit.mock.calls[0][0]();
      expect(cafes.invalidateListCache).toHaveBeenCalledTimes(1);
    });

    it('404s for an unknown application', async () => {
      repo.lockById.mockResolvedValue(undefined);

      await expect(service.approve(99, 1)).rejects.toMatchObject({ response: { code: 'APPLICATION_NOT_FOUND' } });
      expect(repo.createCafeFromApplication).not.toHaveBeenCalled();
    });

    it.each(['APPROVED', 'REJECTED'])('409s when the application is already %s (no second cafe)', async (status) => {
      repo.lockById.mockResolvedValue({ id: 7, user_id: 3, status });

      await expect(service.approve(7, 1)).rejects.toMatchObject({ response: { code: 'APPLICATION_ALREADY_REVIEWED' } });
      expect(repo.createCafeFromApplication).not.toHaveBeenCalled();
      expect(repo.markApproved).not.toHaveBeenCalled();
    });

    it.each(['SUSPENDED', 'INACTIVE', undefined])('409s when the applicant is %s', async (status) => {
      repo.userStatus.mockResolvedValue(status);

      await expect(service.approve(7, 1)).rejects.toMatchObject({ response: { code: 'APPLICANT_NOT_ACTIVE' } });
      expect(repo.createCafeFromApplication).not.toHaveBeenCalled();
    });

    it('409s when the user already owns a cafe and leaves the application untouched', async () => {
      repo.createCafeFromApplication.mockRejectedValue(uniqueError('cafes_user_id_uq'));

      await expect(service.approve(7, 1)).rejects.toMatchObject({ response: { code: 'CAFE_ALREADY_REGISTERED' } });
      expect(repo.markApproved).not.toHaveBeenCalled();
    });

    it('rethrows unknown errors so the transaction rolls back', async () => {
      repo.createCafeFromApplication.mockRejectedValue(new Error('disk full'));

      await expect(service.approve(7, 1)).rejects.toThrow('disk full');
      expect(repo.markApproved).not.toHaveBeenCalled();
    });
  });

  describe('reject', () => {
    it('stores the reason and returns the rejected application', async () => {
      const result = await service.reject(7, 1, 'Address could not be verified');

      expect(repo.markRejected).toHaveBeenCalledWith(7, 1, 'Address could not be verified', tx);
      expect(repo.createCafeFromApplication).not.toHaveBeenCalled();
      expect(result).toMatchObject({ message: 'Cafe application rejected' });
    });

    it('404s for an unknown application', async () => {
      repo.lockById.mockResolvedValue(undefined);

      await expect(service.reject(99, 1, 'no')).rejects.toMatchObject({ response: { code: 'APPLICATION_NOT_FOUND' } });
    });

    it('409s when already reviewed', async () => {
      repo.lockById.mockResolvedValue({ id: 7, user_id: 3, status: 'APPROVED' });

      await expect(service.reject(7, 1, 'late')).rejects.toMatchObject({ response: { code: 'APPLICATION_ALREADY_REVIEWED' } });
      expect(repo.markRejected).not.toHaveBeenCalled();
    });
  });

  describe('lists', () => {
    const rows = (from: number, count: number) => Array.from({ length: count }, (_, i) => ({ id: from - i, cafe_id: null }));

    it('admin page: asks for limit + 1, trims it and returns a cursor when more exist', async () => {
      repo.listAdmin.mockResolvedValue(rows(30, 21));

      const page = await service.listForAdmin({});

      expect(repo.listAdmin).toHaveBeenCalledWith({ status: undefined, cursor: undefined, limit: 21 });
      expect(page.items).toHaveLength(20);
      expect(page).toMatchObject({ has_more: true, next_cursor: 11 });
    });

    it('admin last page: no cursor', async () => {
      repo.listAdmin.mockResolvedValue(rows(5, 3));

      expect(await service.listForAdmin({ limit: 10, status: 'PENDING' as any, cursor: 6 })).toMatchObject({
        has_more: false,
        next_cursor: null,
      });
      expect(repo.listAdmin).toHaveBeenCalledWith({ status: 'PENDING', cursor: 6, limit: 11 });
    });

    it('mine: only asks for the caller own applications', async () => {
      await service.listMine(3);

      expect(repo.listMine).toHaveBeenCalledWith(3);
    });
  });
});
