import type { AccountWithCursor } from '../../src/accounts/accounts.repository';
import { AccountsService } from '../../src/accounts/accounts.service';
import type { AppConfigService } from '../../src/config/config.service';
import { ConnectionManagerService } from '../../src/xrpl/connection-manager.service';
import { SubscriptionService } from '../../src/xrpl/subscription.service';
import {
  FakeLedgerNetwork,
  FIXTURE_ACCOUNTS,
  PRIMARY_URL,
  SECONDARY_URL,
  transportFailure,
} from '../fakes/fake-ledger-client';

const ADDRESS = FIXTURE_ACCOUNTS.monitored;

const config = {
  networkId: 1,
  primaryUrl: PRIMARY_URL,
  secondaryUrl: SECONDARY_URL,
} as unknown as AppConfigService;

function row(enabled: boolean): AccountWithCursor {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    networkId: 1,
    address: ADDRESS,
    label: null,
    enabled,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    lastReconciledLedger: 900,
    lastReconciledAt: null,
  };
}

/** The real service over a fake ledger; PostgreSQL and Redis are stubbed. */
function setup() {
  const network = new FakeLedgerNetwork();
  const connection = new ConnectionManagerService(config, network.factory);
  const release = jest.fn(() => Promise.resolve());
  const accounts = {
    findById: jest.fn(() => Promise.resolve<AccountWithCursor | undefined>(row(true))),
    findByAddress: jest.fn(() => Promise.resolve<AccountWithCursor | undefined>(row(false))),
    enabledSummary: jest.fn(() => Promise.resolve({ enabled: 0, minimumCursor: null })),
    resetCursor: jest.fn(() => Promise.resolve()),
    enableWithinLimit: jest.fn(() => Promise.resolve(true)),
    disable: jest.fn(() => Promise.resolve()),
  };
  const locks = {
    acquireWithin: jest.fn(() => Promise.resolve<unknown>({ release })),
  };
  const reconciliation = {
    reconcileAccount: jest.fn(() => Promise.resolve({ kind: 'OK' })),
  };
  const service = new AccountsService(
    accounts as never,
    connection,
    new SubscriptionService(connection),
    locks as never,
    reconciliation as never,
    { readiness: () => Promise.resolve({ ready: true }) } as never,
    config,
  );
  return { service, network, connection, accounts, locks, reconciliation, release };
}

describe('reactivation', () => {
  it('resets the cursor only after it holds the lease', async () => {
    const { service, connection, accounts, locks, release } = setup();
    accounts.findById.mockResolvedValueOnce(row(false));

    try {
      await expect(service.activate({ address: ADDRESS })).resolves.toMatchObject({
        created: false,
      });
      expect(accounts.resetCursor).toHaveBeenCalledWith(row(false).id, 1000, undefined);
      expect(locks.acquireWithin.mock.invocationCallOrder[0]).toBeLessThan(
        accounts.resetCursor.mock.invocationCallOrder[0] ?? 0,
      );
      expect(release).toHaveBeenCalledTimes(1);
    } finally {
      await connection.stop();
    }
  });

  it('leaves the cursor alone when another request enabled the account first', async () => {
    const { service, connection, accounts, release } = setup();
    // findByAddress saw a disabled account; under the lease it is enabled.
    accounts.findById.mockResolvedValue(row(true));

    try {
      await expect(service.activate({ address: ADDRESS })).rejects.toMatchObject({
        code: 'ACCOUNT_ALREADY_MONITORED',
      });
      expect(accounts.resetCursor).not.toHaveBeenCalled();
      expect(release).toHaveBeenCalledTimes(1);
    } finally {
      await connection.stop();
    }
  });
});

describe('disable', () => {
  it('subscribes the account again once an endpoint returns', async () => {
    const { service, network, connection, accounts } = setup();
    connection.setAccounts([ADDRESS]);
    await connection.start();
    // The unsubscribe succeeds, then both endpoints go away.
    network.primary.override('getValidatedLedgerIndex', () => {
      network.primary.failConnect = true;
      network.secondary.failConnect = true;
      return transportFailure();
    });

    try {
      await expect(service.disable(row(true).id)).rejects.toMatchObject({
        code: 'ACCOUNT_DISABLE_FAILED',
      });
      expect(accounts.disable).not.toHaveBeenCalled();

      network.primary.failConnect = false;
      network.secondary.failConnect = false;
      await connection.start();
      const live = network.primary.live() ?? network.secondary.live();
      expect(live?.subscriptions()).toEqual([ADDRESS]);
    } finally {
      await connection.stop();
    }
  });
});
