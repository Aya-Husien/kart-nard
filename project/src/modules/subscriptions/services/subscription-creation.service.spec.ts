import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UniqueConstraintError } from 'sequelize';
import { SubscriptionCreationService } from './subscription-creation.service.js';

const tx = { id: 'tx' };
const uniqueError = (constraint: string) =>
  new UniqueConstraintError({ parent: { constraint } as any, errors: [] } as any);

describe('SubscriptionCreationService', () => {
  let db: { transaction: any };
  let repository: Record<string, any>;
  let service: SubscriptionCreationService;

  beforeEach(() => {
    db = {
      transaction: vi.fn((_options: unknown, work: (transaction: unknown) => unknown) => work(tx)),
    };
    repository = {
      findPackageForCreation: vi.fn().mockResolvedValue({
        id: 4,
        kind: 'B2C',
        status: 'ACTIVE',
        monthly_price: '120.00',
      }),
      findOwnedCafeForSubscription: vi.fn().mockResolvedValue({ id: 8, status: 'ACTIVE' }),
      createPendingSubscription: vi.fn().mockResolvedValue({
        id: 31,
        user_id: 5,
        package_id: 4,
        cafe_id: null,
        status: 'PENDING',
        package_price_snapshot: '120.00',
        created_at: new Date('2026-12-03T00:00:00.000Z'),
      }),
    };
    service = new SubscriptionCreationService(db as any, repository as any);
  });

  it('creates a PENDING B2C subscription with a price snapshot and no cafe', async () => {
    const result = await service.createForCustomer(5, 4);
    expect(repository.findPackageForCreation).toHaveBeenCalledWith(4, tx);
    expect(repository.findOwnedCafeForSubscription).not.toHaveBeenCalled();
    expect(repository.createPendingSubscription).toHaveBeenCalledWith(
      { user_id: 5, package_id: 4, cafe_id: null, package_price_snapshot: '120.00' },
      tx,
    );
    expect(result).toMatchObject({ id: 31, status: 'PENDING', cafe_id: null });
  });

  it('creates a PENDING B2B subscription linked to the caller-owned cafe', async () => {
    repository.findPackageForCreation.mockResolvedValue({ id: 4, kind: 'B2B', status: 'ACTIVE', monthly_price: '250.00' });
    repository.createPendingSubscription.mockResolvedValue({
      id: 32, user_id: 5, package_id: 4, cafe_id: 8, status: 'PENDING',
      package_price_snapshot: '250.00', created_at: new Date(),
    });
    const result = await service.createForCafeOwner(5, 4);
    expect(repository.findOwnedCafeForSubscription).toHaveBeenCalledWith(5, tx);
    expect(repository.createPendingSubscription).toHaveBeenCalledWith(
      { user_id: 5, package_id: 4, cafe_id: 8, package_price_snapshot: '250.00' },
      tx,
    );
    expect(result).toMatchObject({ status: 'PENDING', cafe_id: 8 });
  });

  it('rejects missing, inactive or wrong-kind packages', async () => {
    for (const pkg of [undefined, { id: 4, kind: 'B2B', status: 'ACTIVE' }, { id: 4, kind: 'B2C', status: 'INACTIVE' }]) {
      repository.findPackageForCreation.mockResolvedValueOnce(pkg);
      await expect(service.createForCustomer(5, 4)).rejects.toMatchObject({ response: { code: 'INVALID_PACKAGE' } });
    }
    expect(repository.createPendingSubscription).not.toHaveBeenCalled();
  });

  it('requires an approved cafe before creating B2B subscription', async () => {
    repository.findPackageForCreation.mockResolvedValue({ id: 4, kind: 'B2B', status: 'ACTIVE', monthly_price: '250.00' });
    repository.findOwnedCafeForSubscription.mockResolvedValue(undefined);
    await expect(service.createForCafeOwner(5, 4)).rejects.toMatchObject({ response: { code: 'CAFE_NOT_REGISTERED' } });
    expect(repository.createPendingSubscription).not.toHaveBeenCalled();
  });

  it('rejects subscriptions for an inactive cafe', async () => {
    repository.findPackageForCreation.mockResolvedValue({ id: 4, kind: 'B2B', status: 'ACTIVE', monthly_price: '250.00' });
    repository.findOwnedCafeForSubscription.mockResolvedValue({ id: 8, status: 'INACTIVE' });
    await expect(service.createForCafeOwner(5, 4)).rejects.toMatchObject({ response: { code: 'CAFE_INACTIVE' } });
  });

  it('maps the partial unique-index race to 409', async () => {
    repository.createPendingSubscription.mockRejectedValue(uniqueError('subscriptions_one_non_ended_per_user'));
    await expect(service.createForCustomer(5, 4)).rejects.toMatchObject({ response: { code: 'ACTIVE_SUBSCRIPTION_EXISTS' } });
  });
});
