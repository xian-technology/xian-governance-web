# Architecture

`xian-governance-web` is a validator governance operations console. It combines
a small Express read API with a React client that submits signed governance
actions through the connected Xian wallet (browser extension or WalletConnect).

## Components

- `src/server/main.ts`: runtime entrypoint, configuration loading, and server
  startup.
- `src/server/app.ts`: Express app, API routes, middleware, and Vite or static
  client mounting.
- `src/server/config.ts`: environment-driven network configuration.
- `src/server/rpc.ts`: `@xian-tech/client` wrapper and ABCI query helpers.
- `src/server/governanceService.ts`: normalized governance read model for
  proposals, complete validator lifecycle/stake/slash state, votes, state
  patches, policy, history, and simulation.
- `src/client/App.tsx`: application shell that maps the current address to a
  page in `src/client/views/`.
- `src/client/router.ts`: page addresses on the browser history, so proposals,
  validators, and patches can be linked. The server returns `index.html` for
  every non-API path.
- `src/client/console.tsx`: the selected network, the wallet session, and the
  queries that several pages share.
- `src/client/proposalDraft.ts`: pure conversion from the proposal form to the
  exact call that is previewed, simulated, and signed.
- `src/client/styles/`: design tokens (`base.css`), component and page styles,
  and all animations (`motion.css`), which reduced-motion settings switch off.
- `src/client/walletNetwork.ts`: the shown network as a connected wallet needs
  it, chain ID and receipts, read through the API.
- `src/client/wallet.ts`: wallet discovery, request submission, and
  structured transaction failure receipts.
- `src/client/ProposalVoteActions.tsx`: vote controls scoped to the current
  account, chain, network, and proposal. A confirmed out-of-chi vote exposes an
  explicit retry; changing the signing context cancels pending retry preflight.
- `src/client/voteRetry.ts`: current eligibility checks and simulation for the
  same vote choice, using the SDK chi estimate margin before wallet approval.
- `src/shared/`: normalized API types, formatting helpers, and state-patch hash
  logic shared by client and server.

## Runtime Flow

```mermaid
flowchart LR
  Browser["React client"] --> API["Express API"]
  API --> SDK["@xian-tech/client"]
  SDK --> Node["Xian RPC node"]
  Browser --> Wallet["Xian wallet"]
  Wallet --> Provider["@xian-tech/provider"]
  Provider --> Node
```

## Dependency Direction

- The app consumes JS SDK packages from the sibling `xian-js` repo.
- The server is read-only for governance actions and never holds validator
  private keys.
- The connected wallet signs governance transactions.
- Shared state-patch hash logic lives in `src/shared/` so the UI and tests use
  the same canonical JSON behavior.

## Boundaries

- This repo is not a historical governance indexer. It reads current node state
  directly and exposes normalized API responses for the UI.
- Authentication, TLS, CSP, validator allowlisting, and network exposure policy
  belong at the hosting or reverse-proxy layer.
- Multi-network environment parsing is not implemented yet; the current config
  loader builds one network from environment variables.

## Chain Reads

The service currently uses a direct-RPC strategy:

- chain status from `XianClient.getStatus()`
- protocol proposals from `governance.proposal_count` and
  `governance.get_proposal`
- protocol vote records from `governance.get_members` plus
  `governance.proposal_votes` / `governance.proposal_vote_weights`
- validator proposals from `validators.total_votes` and
  `/validators_vote/<id>`
- validator vote records from `/validators_vote_records/<id>`
- validator registry from `validators.get_validator_count()` and
  `validators.get_validators_page()` in 25-record requests; active/candidate
  fallbacks use `/validators_active` and `/validators_candidates`
- state-patch metadata from `governance.get_patch`
- protocol upgrade and cancellation proposals with the status the node sets

This keeps the app useful against a plain node. Historical event timelines,
transaction hashes, node readiness attestations, and BDS-backed backfills are
future indexer work described in `docs/implementation-proposal.md`.

Key pagination rejects repeated cursors. Protocol vote reads then use the
existing current-member fallback when the node cannot provide a complete scan.

Validator registry reads capture the initial append-only registry count and
return that prefix, so registrations during the scan do not extend it. Invalid,
incomplete, repeated or failed pages fail the request instead of reporting an
empty inactive list. Active and candidate reads must also return valid lists.
The service rejects a validator listed as both active and a candidate, as well
as registry pages that contradict the active set or omit a pending or approved
member from the candidate list. These reads can span a membership change.
If both the contract read and its ABCI fallback fail, the service cannot
classify the remaining records as inactive. The console displays an unavailable notice and marks any
previously loaded records as stale. The membership contract must expose both
registry methods; an active/candidate subset is not a substitute for a failed
registry read. Each chain request is bounded; the existing
HTTP response and browser table still contain the complete captured registry
and use memory proportional to its size. HTTP and table pagination remain
future work for very large lifetime registries.

## Amounts and Times

The console selects `xian_vm_v2`. In contract-call kwargs and validator-vote
JSON, write decimal and integer literals directly. The preview, simulator and
wallet receive the same exact values. The amount of a treasury payout has its own
field and keeps all 30 decimal places.
Large integers use `__big_int__` and decimals use `__fixed__` in the call preview.
The four reward shares must sum to exactly one at the VM’s 30-place scale.
A chi cost change takes a positive integer of at most 61 digits in chi per XIAN.
Validator power is limited to 1 through `10^12`, and the unbonding period to
0 through 106,750 days.
The API returns decimal strings and preserves large voting weights, token
bonds and nanosecond timestamps as text.

Contract datetime strings without an offset represent UTC. The API adds an
explicit `Z` to these timestamps, preserving their microseconds, so proposal
expiry and validator lifecycle times have the same instant in every timezone.
Offset-aware timestamps retain their supplied offset; absent times remain null.

## Treasury Payouts

An approved `dao_payout` waits in the `dao` contract, which keeps its amount, recipient,
date and status in `payouts:<proposal id>`. The date in this row is only the earliest: the
wait starts with the block after the approval, which comes much later when the chain halted
in between. So the service asks `get_payout` with every payout proposal, which gives the
exact date, or none in the block of the approval. List, overview and proposal page agree. A payout without a record on
an approved vote was paid at once, as networks did before the wait existed. A node that
does not answer is an error and never counts as "no payout".

Whether a payout is due follows the time of the latest block, not the clock of the
browser. Token balances come from the index; without one, the page shows XIAN and every
token that a proposal names, read from the state.

## State-Patch Hashes

The browser verifier uses the same
canonical JSON ordering and SHA-256 bundle hash format expected by the
chain-side state-patch workflow for supported JSON values. It uses Unicode
code-point ordering and ASCII escaping, including nested numeric-looking keys.
Both paste flows apply the node's V2 JSON number rule before hashing:
plain numbers must be safe integers other than `-0`; write larger integers
as `{"__big_int__": "..."}` and fractions as `{"__fixed__": "..."}`.
Bundles the node would refuse to load are rejected.
When a change targets `contract.__source__`, omit its comment or provide
a string. Empty strings are valid. Explicit null comments on other changes
and null summary or URI fields remain null. After editing a pasted bundle,
recompute its hash before proposing. Clear the JSON for manual hash entry.
Duplicate change keys and
direct generated-artifact patches are rejected. The browser accepts standard
JSON up to 1 MiB of text and 128 nesting levels.

## Validation

```bash
npm install
npm run validate
```
