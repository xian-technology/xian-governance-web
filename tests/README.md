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
- `wallet.test.ts`, `validatorVote.test.ts` — wallet flows and vote
  submission payloads.
- `statePatchHash.test.ts` — canonical bundle hashing; guards the chain-side
  hash contract.
- `governanceService.test.ts`, `validatorRegistry.test.ts`,
  `validatorUnbonds.test.ts` — governance and validator data from the node.
- `proposalDraft.test.ts`, `proposalEffect.test.ts`, `protocolProposal.test.ts`,
  `statePatchText.test.ts` — writing a proposal and explaining its effect.
- `ViewerStatus.test.tsx`, `walletNetwork.test.ts` — signed-in viewer and wrong
  wallet network.
- `format.test.ts`, `governanceContractDates.test.ts` — display helpers and dates.
- `setup.ts` — shared test environment setup.

## Notes

- `statePatchHash.test.ts` pins a cross-repo contract; update it only together
  with the chain-side state-patch workflow.
- The numeric state-patch fixtures come from the node itself
  (`StatePatchManager._load_bundle_file`). Capture them with
  `../xian-abci/.venv/bin/python scripts/capture-state-patch-fixtures.py`. They
  cover safe-integer boundaries, tagged `__fixed__` and `__big_int__` values and
  500 seeded binary64 samples. Each records the digest of the node, or that the
  node refused the file. The browser tests read the original JSON text and must
  reach the same result.

## Next

- Run `npm run test` from the repo root.
