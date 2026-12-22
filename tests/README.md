# Tests

## Purpose

Vitest coverage for the governance console: API routes, RPC normalization,
client helpers, wallet integration, and the canonical state-patch hash.

## Contents

- `api.test.ts`, `rpc.test.ts`, `config.test.ts` — server API,
  environment configuration, and node-read behavior.
- `App.test.tsx` — client rendering, navigation, and page behavior.
- `router.test.ts`, `present.test.ts`, `validatorLifecycle.test.ts`,
  `proposalFilters.test.ts` — page addresses, wording and numbers, validator
  next steps, and list order.
- `ProposalVoteActions.test.tsx` — confirmed out-of-chi retries, current
  eligibility and chi estimates, wallet context changes, and fresh approval.
- `wallet.test.ts`, `validatorVote.test.ts` — injected-wallet flows and vote
  submission payloads.
- `statePatchHash.test.ts` — canonical bundle hashing; guards the chain-side
  hash contract.
- `format.test.ts` — shared display helpers.
- `setup.ts` — shared test environment setup.

## Notes

- `statePatchHash.test.ts` pins a cross-repo contract; update it only together
  with the chain-side state-patch workflow.

## Next

- Run `npm run test` from the repo root.

State-patch numeric fixtures are captured through the sibling node’s actual
`StatePatchManager._load_bundle_file` using
`../xian-abci/.venv/bin/python scripts/capture-state-patch-fixtures.py`. They
include safe-integer boundaries, tagged `__fixed__` and `__big_int__` values
and 500 seeded binary64 samples. Each fixture records the node's digest or
that the node refused the file; browser tests consume the original JSON text
and must reach the same result.
