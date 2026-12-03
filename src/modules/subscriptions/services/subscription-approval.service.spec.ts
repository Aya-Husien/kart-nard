import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SubscriptionApprovalService } from './subscription-approval.service.js';

const tx = { id: 'tx' };

describe('SubscriptionApprovalService', () => {
  let db: { transaction: any };
  let repository: Record<string, any>;
  let service: SubscriptionApprovalService;
  let subscription: Record<string, any>;
  const approvedAt = new Date('2026-12-03T00:00:00.000Z');

  beforeEach(() => {
    db = {
      transaction: vi.fn((_options: unknown, work: (transaction: unknown) => unknown) => work(tx)),
    };
    subscription = {
      id: 19,
      user_id: 5,
      package_id: 4,
      cafe_id: null,
      status: 'PENDING',
    };
    repository = {
      lockById: vi.fn().mockResolvedValue(subscription),
      findPackageForApproval: vi.fn().mockResolvedValue({ id: 4, kind: 'B2C', status: 'ACTIVE' }),
      findUserForApproval: vi.fn().mockResolvedValue({ id: 5, status: 'ACTIVE', role: 'CUSTOMER' }),
      findCafeForApproval: vi.fn(),
      getDatabaseNow: vi.fn().mockResolvedValue(approvedAt),
      markApproved: vi.fn().mockResolvedValue(undefined),
    };
    service = new SubscriptionApprovalService(db as any, repository as any);
  });

  it('approves a pending B2C subscription and starts the 72-hour window', async () => {
    const result = await service.approve(19, 2);

    expect(repository.lockById).toHaveBeenCalledWith(19, tx);
    expect(repository.findPackageForApproval).toHaveBeenCalledWith(4, tx);
    expect(repository.findUserForApproval).toHaveBeenCalledWith(5, tx);
    expect(repository.findCafeForApproval).not.toHaveBeenCalled();
    expect(repository.markApproved).toHaveBeenCalledWith(
      subscription,
      {
        adminId: 2,
        approvedAt,
        selectionDeadlineAt: new Date('2026-12-06T00:00:00.000Z'),
      },
      tx,
    );
    expect(result).toMatchObject({ id: 19, status: 'APPROVED', handled_by: 2 });
    expect(result.selection_deadline_at).toEqual(new Date('2026-12-06T00:00:00.000Z'));
  });

  it('validates the owned active cafe for B2B subscriptions', async () => {
    subscription.cafe_id = 8;
    repository.findPackageForApproval.mockResolvedValue({ id: 4, kind: 'B2B', status: 'ACTIVE' });
    repository.findCafeForApproval.mockResolvedValue({ id: 8, status: 'ACTIVE' });

    await service.approve(19, 2);

    expect(repository.findCafeForApproval).toHaveBeenCalledWith(8, 5, tx);
    expect(repository.markApproved).toHaveBeenCalledOnce();
  });

  it('rejects a subscription that is not PENDING', async () => {
    subscription.status = 'APPROVED';

    await expect(service.approve(19, 2)).rejects.toMatchObject({ status: 409 });
    expect(repository.markApproved).not.toHaveBeenCalled();
  });

  it('rejects an inactive package', async () => {
    repository.findPackageForApproval.mockResolvedValue({ id: 4, kind: 'B2C', status: 'INACTIVE' });

    await expect(service.approve(19, 2)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'PACKAGE_NOT_ACTIVE' }),
    });
    expect(repository.markApproved).not.toHaveBeenCalled();
  });

  it('rejects a suspended customer account', async () => {
    repository.findUserForApproval.mockResolvedValue({ id: 5, status: 'SUSPENDED', role: 'CUSTOMER' });

    await expect(service.approve(19, 2)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'CUSTOMER_NOT_ELIGIBLE' }),
    });
    expect(repository.markApproved).not.toHaveBeenCalled();
  });

  it('rejects a package kind mismatch', async () => {
    repository.findPackageForApproval.mockResolvedValue({ id: 4, kind: 'B2B', status: 'ACTIVE' });

    await expect(service.approve(19, 2)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'SUBSCRIPTION_PACKAGE_KIND_MISMATCH' }),
    });
    expect(repository.markApproved).not.toHaveBeenCalled();
  });

  it('returns not found for an unknown subscription', async () => {
    repository.lockById.mockResolvedValue(undefined);

    await expect(service.approve(999, 2)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'SUBSCRIPTION_NOT_FOUND' }),
    });
  });
});
