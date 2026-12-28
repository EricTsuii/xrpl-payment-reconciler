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
