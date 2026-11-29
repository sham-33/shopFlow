import { join } from 'node:path';
import {
  startTestDatabase,
  type TestDatabase,
} from '../../../../libs/common/test/helpers/test-database.js';
import { paymentDatabaseConfig } from '../../src/config/database.config.js';
import { TypeOrmWalletRepository } from '../../src/repository/typeorm-wallet.repository.js';

const ALICE = 'a1111111-1111-4111-8111-111111111111';
/** ₹10,00,000 in paise. */
const MAX = 100_000_000;

describe('TypeOrmWalletRepository (Postgres)', () => {
  let database: TestDatabase;
  let wallets: TypeOrmWalletRepository;

  const balanceOf = async (customerId: string): Promise<number | undefined> =>
    (await wallets.findByCustomerId(customerId))?.balancePaise;

  beforeAll(async () => {
    database = await startTestDatabase(
      paymentDatabaseConfig(),
      join(import.meta.dirname, '../../src/migrations'),
    );
    wallets = new TypeOrmWalletRepository(database.dataSource);
  });

  afterAll(async () => {
    await database.stop();
  });

  beforeEach(async () => {
    await database.dataSource.query('TRUNCATE wallets');
  });

  it('creates the wallet on the first top-up, with that balance', async () => {
    expect(await wallets.topUp(ALICE, 50025, MAX)).toBe(true);

    expect(await wallets.findByCustomerId(ALICE)).toMatchObject({
      customerId: ALICE,
      balancePaise: 50025,
      version: 1,
    });
  });

  it('adds to the balance on later top-ups, moving the version on', async () => {
    await wallets.topUp(ALICE, 50000, MAX);
    await wallets.topUp(ALICE, 1, MAX);

    expect(await wallets.findByCustomerId(ALICE)).toMatchObject({
      balancePaise: 50001,
      version: 2,
    });
  });

  it('lets the balance reach the limit exactly', async () => {
    await wallets.topUp(ALICE, MAX - 100, MAX);

    expect(await wallets.topUp(ALICE, 100, MAX)).toBe(true);
    expect(await balanceOf(ALICE)).toBe(MAX);
  });

  it('refuses a top-up past the limit, changing nothing', async () => {
    await wallets.topUp(ALICE, MAX - 100, MAX);

    expect(await wallets.topUp(ALICE, 101, MAX)).toBe(false);
    expect(await balanceOf(ALICE)).toBe(MAX - 100);
  });

  it('creates no wallet when the first top-up is already past the limit', async () => {
    expect(await wallets.topUp(ALICE, MAX + 1, MAX)).toBe(false);
    expect(await wallets.findByCustomerId(ALICE)).toBeNull();
  });

  it('counts every one of 20 top-ups made at the same time, including racing first ones', async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, () => wallets.topUp(ALICE, 10000, MAX)),
    );

    expect(results.every(Boolean)).toBe(true);
    expect(await balanceOf(ALICE)).toBe(200000);
  });

  describe('debit', () => {
    it('takes the amount when the balance covers it, down to exactly zero', async () => {
      await wallets.topUp(ALICE, 50000, MAX);

      expect(await wallets.debit(ALICE, 20000)).toBe(true);
      expect(await wallets.debit(ALICE, 30000)).toBe(true);
      expect(await balanceOf(ALICE)).toBe(0);
    });

    it('refuses an amount above the balance, changing nothing', async () => {
      await wallets.topUp(ALICE, 50000, MAX);

      expect(await wallets.debit(ALICE, 50001)).toBe(false);
      expect(await balanceOf(ALICE)).toBe(50000);
    });

    it('refuses a customer who has no wallet', async () => {
      expect(await wallets.debit(ALICE, 1)).toBe(false);
    });

    it('never overspends: of 10 charges of ₹100 at once on ₹500, exactly 5 go through', async () => {
      await wallets.topUp(ALICE, 50000, MAX);

      const results = await Promise.all(
        Array.from({ length: 10 }, () => wallets.debit(ALICE, 10000)),
      );

      expect(results.filter(Boolean)).toHaveLength(5);
      expect(await balanceOf(ALICE)).toBe(0);
    });
  });

  describe('credit', () => {
    it('gives the amount back, even above the top-up limit', async () => {
      await wallets.topUp(ALICE, MAX, MAX);

      expect(await wallets.credit(ALICE, 10000)).toBe(true);
      expect(await balanceOf(ALICE)).toBe(MAX + 10000);
    });

    it('reports a customer who has no wallet', async () => {
      expect(await wallets.credit(ALICE, 10000)).toBe(false);
    });
  });

  it('finds no wallet for a customer who never topped up', async () => {
    expect(await wallets.findByCustomerId(ALICE)).toBeNull();
  });
});
