# xian-governance-web

`xian-governance-web` is the validator operations console for Xian
governance. It gives validators and observers one browser surface for chain
status, protocol proposals, validator-governance proposals, voting state,
active validators, pending candidates, scheduled state patches, and local
state-patch bundle verification.

The app is a TypeScript full-stack web app: a small Express API reads chain
state through `@xian-tech/client`, while the React client submits governance
transactions through the Xian wallet the user connects: the browser extension
or, over WalletConnect, a wallet on the phone. The backend is read-only for governance actions; it
does not hold validator keys and does not proxy signed transactions.

## Governance Flow

```mermaid
flowchart LR
  Validator["Validator or observer"] --> React["React operations console"]
  React --> API["Express governance API"]
  API --> Client["@xian-tech/client"]
  Client --> Node["Xian RPC node"]
  React --> Wallet["Xian wallet"]
  Wallet --> Provider["@xian-tech/provider"]
  Provider --> Node
  API --> Protocol["governance contract"]
  API --> Membership["validators contract"]
  React --> Hash["State patch hash verifier"]
```

## Quick Start

This repo consumes the Xian JS packages from the sibling `xian-js` checkout.
The expected local layout is:

```text
.../xian/
  xian-js/
  xian-governance-web/
```

Install dependencies and start the local development server:

```bash
npm install
npm run dev
```

The server binds to `http://127.0.0.1:4173` by default. In development,
Express serves the API and mounts Vite middleware for the React app.

For a production build:

```bash
npm run build
npm run start
```

`npm run build` compiles the Express server with `tsc` and writes the Vite
client bundle to `dist/client`. `npm run start` runs `dist/server/main.js`;
set `NODE_ENV=production` when running behind a production process manager so
Express serves the built client bundle.

## Principles

- **Validator operations, not marketing.** The first screen answers "what
  needs my vote?" and then shows the network and recent activity.
- **Red means attention.** The seal red marks what needs the user or went
  wrong, never decoration. Motion shows a change (a vote recorded, a page
  opened) and stops when the system asks for reduced motion.
- **Wallet-first signing.** Votes and proposal creation are submitted through
  the connected wallet. Users review and sign the exact chain call there. For
  a wallet on the phone the browser waits for the receipt through this app's
  own API, because it has no node of its own to ask.
- **Read-only backend.** The Express server reads chain state, normalizes it
  for the UI, and exposes simulation. It does not store private keys or submit
  validator transactions.
- **Two governance layers, one model.** Protocol governance from
  `governance` and validator governance from `validators` are normalized into
  common proposal, vote, validator, and state-patch types under `src/shared/`.
- **Direct RPC mode.** The current app reads current governance state directly
  from a configured Xian RPC node. It is not a persistent historical indexer.
- **SDK contract lives in `xian-js`.** RPC calls and wallet behavior
  come from the sibling JS / TS SDK packages rather than repo-local copies.
- **State-patch hashes are deterministic.** The browser verifier uses the same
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

## Contract amounts and votes

The console selects `xian_vm_v2`. In contract-call kwargs and validator-vote
JSON, write decimal and integer literals directly. The preview, simulator and
wallet receive the same exact values. A fractional DAO payout can use
`{"contract_name":"currency","amount":0.000000000000000000000000000001,"to":"..."}`.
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

## Capabilities

| Area | What the app does |
| --- | --- |
| Overview | Opens on what needs your vote (or, without a wallet, on what is open), the state of the network, the next scheduled state patch, and recent governance activity. |
| Proposals | Lists protocol and validator-governance proposals in one filterable view (layer, status, type, needs-my-vote, emergency, expiring-soon, free-text search) with status, type, generated title, vote totals, weights, and thresholds. |
| Proposal page | Every proposal has its own address, `/proposals/<layer>/<id>`, for sharing. Shows its metadata, a quorum track with one segment per validator and a threshold mark, an effect/risk preview, per-account eligibility, a voter matrix that distinguishes "not voted" from "ineligible", off-chain references (explicit URI plus links detected in summaries), raw payload JSON, and wallet-backed yes / no / expire actions. Signing is blocked on a wallet/network chain-id mismatch. A confirmed vote that runs out of chi offers an explicit "Vote again" action: it checks current eligibility, simulates the same choice again, and requests a new wallet approval with estimated chi plus the 2-chi margin. The failed transaction fee remains charged; uncertain confirmations and other failures are not retried automatically. |
| New proposal | Typed wizard for protocol contract-call, protocol state-patch, and all validator-governance vote types, with local validation, immutable recovery-vote enforcement, state-patch activation-height checks, an exact-call preview, and a `/simulate` preflight before signing in the wallet. |
| Validators | Displays active, candidate, and exited/removed validators from the complete registry, with operational attention counts and detail covering lifecycle timestamps, selection eligibility, power, bonds/delegation, pending unbonds, commission/rewards, jail/unjail, slash totals, and last evidence. |
| State patches | Lists scheduled patches returned by `governance.get_patch` with a detail panel, and verifies pasted bundle JSON against the canonical bundle hash — including a direct match check against a selected patch's on-chain `bundle_hash`. |
| Rules | Shows governance thresholds and delays, validator-set policy (`validators.get_policy_config`), registration fee, and allowed vote types, and marks the immutable recovery votes. |
| Simulation | Exposes a backend `/simulate` endpoint for read-only preflight calls through the configured Xian node. |

Pending unbonds with no `next_unbond_unlock_at` remain visible as **Awaiting
time anchor**. The console waits for a later finalized block to provide their
unlock time and never derives one from creation time or the local clock. A dated
next unlock applies to the earliest dated record; check each record's own time
before claiming.

In **New proposal**, the **Validator governance** vote type **Update policy** can set the limit on new voting
power. The policy view marks downtime settings as inactive on Malachite and
the proposal form omits them. A rejected preflight shows the chain's error
before the operator decides whether to submit.

**Simulate** displays the result for the current proposal call, network, and
sender. Editing the call or changing its network or sender hides that result.

## Configuration

Copy `.env.example` to `.env` when the local defaults are not enough:

```bash
cp .env.example .env
```

| Variable | Purpose | Default |
| --- | --- | --- |
| `PORT` | HTTP port for the Express server. | `4173` |
| `XIAN_GOVERNANCE_HOST` | HTTP bind host for the Express server. Overrides `HOST` when both are set. Use an unbracketed IPv6 literal such as `::1` for IPv6 binds. | `127.0.0.1` |
| `HOST` | Generic HTTP bind-host fallback when `XIAN_GOVERNANCE_HOST` is unset. | unset |
| `XIAN_NETWORK_ID` | Stable network id used by API routes and React Query keys. | `local` |
| `XIAN_NETWORK_NAME` | Human-readable network name shown in the selector. | `Local Xian` |
| `XIAN_CHAIN_ID` | Optional chain id override used when the node status cannot provide one. | unset |
| `XIAN_RPC_URL` | Xian node RPC URL used for reads, ABCI queries, simulation, and wallet calls. Bracket IPv6 literals, for example `http://[::1]:26657`. | `http://127.0.0.1:26657` |
| `XIAN_DASHBOARD_URL` | Optional link target for an existing node dashboard. Bracket IPv6 literals, for example `http://[::1]:8080`. | `http://127.0.0.1:8080` |
| `XIAN_GOVERNANCE_CONTRACT` | Protocol-governance contract name. | `governance` |
| `XIAN_MEMBERSHIP_CONTRACT` | Validator-governance / membership contract name. | `validators` |
| `VITE_WALLETCONNECT_PROJECT_ID` | Build-time variable (shell environment, not `.env`): WalletConnect project ID. Empty offers only the browser extension. | the shared Xian project |
| `CORS_ORIGINS` | Comma-separated cross-origin allowlist for the API. Empty means same-origin only; `*` allows any origin. | unset (same-origin) |

The current config loader builds a single network from environment variables.
The shared `NetworkConfig` type already supports multiple networks, but
multi-network environment parsing is not implemented yet.

## Key Directories

- `src/server/` — Express API and chain read layer:
  - `main.ts` — runtime entrypoint, config loading, service wiring, and bind
    address.
  - `app.ts` — API routes, JSON middleware, error handling, and Vite /
    production frontend mounting.
  - `config.ts` — environment-driven network configuration.
  - `governanceService.ts` — proposal, vote, validator, overview, state-patch,
    and simulation normalization.
  - `rpc.ts` — `@xian-tech/client` wrapper plus ABCI query helpers.
- `src/client/` — React operations console:
  - `App.tsx`, `Shell.tsx`, `router.ts` — app shell, navigation, and page
    addresses.
  - `views/` — one file per page: overview, proposals, validators, patches,
    and rules.
  - `CreateProposal.tsx`, `ProposalFields.tsx`, `proposalDraft.ts` — proposal
    form, its inputs, and the pure step from a draft to the exact call.
  - `console.tsx` — current network, wallet, and shared queries.
  - `api.ts` — typed frontend API client.
  - `walletNetwork.ts` — the shown network as a connected wallet needs it:
    chain ID and receipts.
  - `wallet.ts` — wallet discovery, account / chain tracking, voting
    calls, and vote eligibility helpers.
  - `styles/`, `main.tsx` — design tokens, component and motion styles, and
    the Vite entrypoint.
- `public/` — favicon and self-hosted fonts with their licenses.
- `src/shared/` — code shared across client and server:
  - `types.ts` — normalized governance API types.
  - `format.ts` — value coercion, title generation, and display helpers.
  - `statePatchHash.ts` — canonical state-patch bundle parsing and hashing.
- `tests/` — Vitest coverage for API behavior, React rendering, wallet-facing
  UI flows, and state-patch hash compatibility.
- `docs/ARCHITECTURE.md` — component boundaries and dependency direction.
- `docs/BACKLOG.md` — repo-local follow-ups.
- `docs/implementation-proposal.md` — product and technical proposal that
  describes the broader governance-console target state.
- `vite.config.ts`, `tsconfig.json`, `tsconfig.server.json` — Vite, Vitest,
  browser TypeScript, and server TypeScript configuration.

## API Surface

The React app talks to the local Express API:

| Route | Purpose |
| --- | --- |
| `GET /api/health` | Lightweight health check. |
| `GET /api/networks` | Configured network list. |
| `GET /api/networks/:networkId/overview` | Chain status, validator count, voting weight, pending proposals, expiring proposals, scheduled patch count, and governance parameters. |
| `GET /api/networks/:networkId/proposals` | Unified protocol and validator-governance proposal list. Accepts `?account=` to attach per-viewer eligibility (`viewer`). |
| `GET /api/networks/:networkId/policy` | Validator-set policy (`validators.get_policy_config`), governance parameters, registration fee, allowed vote types, and the contract-declared immutable recovery subset. |
| `GET /api/networks/:networkId/history` | Recent normalized governance events (BDS when available). |
| `GET /api/networks/:networkId/proposals/:layer/:proposalId` | Proposal detail for `protocol` or `validator` governance. Accepts `?account=` for viewer eligibility. |
| `GET /api/networks/:networkId/proposals/:layer/:proposalId/votes` | Voter records for one proposal. |
| `GET /api/networks/:networkId/validators` | Active validators, pending/approved candidates, and inactive terminal records with normalized lifecycle, staking, slashing, evidence, and unbond state. |
| `GET /api/networks/:networkId/state-patches` | State patches associated with protocol-governance proposals. |
| `GET /api/networks/:networkId/transactions/:txHash` | Receipt of a transaction, or `null` while it is not confirmed. |
| `POST /api/networks/:networkId/simulate` | Read-only transaction simulation through the configured node. |

A read the node does not answer, because it is down or has no simulation capacity
left, is retried and then returned as status 502. It is never reported as an
empty list, so "no open votes" always comes from the chain.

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

## Validation

```bash
npm install
npm run typecheck       # browser + server TypeScript
npm run test            # Vitest unit / component / API tests
npm run build           # server compile + Vite production build
npm run validate        # typecheck + test + build
```

Run the app against a local Xian node for functional validation:

```bash
cd ../xian-stack
make localnet-build
make localnet-init
make localnet-up
make localnet-status

cd ../xian-governance-web
XIAN_RPC_URL=http://127.0.0.1:37000 npm run dev
```

Set the wallet to the same chain id and RPC URL before testing
votes or proposal creation.

## Deployment Notes

- The process binds to `XIAN_GOVERNANCE_HOST` or `HOST`, defaulting to
  `127.0.0.1`, so production deployments normally place a reverse proxy in
  front of it. For IPv6 loopback binds, set `XIAN_GOVERNANCE_HOST=::1`.
- Set `NODE_ENV=production` before `npm run start` so the server serves
  `dist/client` instead of mounting Vite middleware.
- Configure `XIAN_RPC_URL` to a node reachable from the server and configure
  the browser wallet to the same network before signing. Use bracketed IPv6
  literals in configured URLs, such as `http://[::1]:26657`.
- Keep TLS, CSP, authentication / network access policy, and validator
  allowlisting at the reverse-proxy or hosting layer. This app does not add an
  operator login boundary by itself.
- Treat proposal summaries, URIs, and JSON payloads as untrusted input. The UI
  renders them as text / JSON and only opens `http` or `https` off-chain
  references.

## Requirements

- Node.js compatible with the installed Vite / TypeScript toolchain
- npm
- sibling `xian-js` checkout for local `@xian-tech/client`,
  `@xian-tech/provider`, and `@xian-tech/types` file dependencies
- reachable Xian RPC node
- Xian wallet (browser or phone) for voting and proposal creation

## Related Docs

- [`../xian-js/README.md`](../xian-js/README.md) — JS / TS SDK and injected provider consumed by this app
- [`../xian-wallet-browser/README.md`](../xian-wallet-browser/README.md) — browser wallet used for governance signing
- [`../xian-stack/README.md`](../xian-stack/README.md) — local Xian stack for development and validation
- [`../xian-configs/README.md`](../xian-configs/README.md) — governance and `validators` contract configuration
- [`../xian-docs-web/README.md`](../xian-docs-web/README.md) — public Xian documentation site
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — governance web component boundaries and runtime flow
- [docs/BACKLOG.md](docs/BACKLOG.md) — repo-local follow-ups
