## [Unreleased]

### Fixed

- An endpoint that answers `notSynced` triggers one failover and one retry.
- An account that stays enabled after a failed disable keeps its live subscription.
- Concurrent activations of one account can no longer move the cursor past unreconciled ledgers.

## [0.1.0]

### Added

- NestJS backend running on Fastify.
- PostgreSQL persistence with Drizzle ORM.
- Redis-backed per-account reconciliation leases.
- Primary and secondary XRPL WebSocket endpoints.
- Validated account subscriptions.
- Periodic account_tx reconciliation.
- Gap recovery after disconnect and endpoint failover.
- XRP and issued-currency payment normalization.
- delivered_amount-based accounting.
- CTID generation and validation.
- Durable reconciliation cursors.
- Idempotent payment persistence.
- Transactional outbox.
- HMAC-signed at-least-once webhook delivery.
- REST account and payment APIs.
- Deterministic XRPL protocol fixtures.
- Failure-driven integration and end-to-end tests.
- Docker Compose local environment.
- GitHub Actions CI.
