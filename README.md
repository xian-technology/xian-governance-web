# xian-governance-web

[![CI](https://github.com/xian-technology/xian-governance-web/actions/workflows/validate.yml/badge.svg)](https://github.com/xian-technology/xian-governance-web/actions/workflows/validate.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

`xian-governance-web` is the console for governing a Xian network. Validators see what
needs their vote, review proposals, create new ones and sign with their wallet.
Observers can read everything without one.

It is an optional app beside a node: a small Express API reads the chain, and a React
client shows it. The [setup guide](https://docs.xian.technology/node/governance-web) is
written for operators, and [protocol
governance](https://docs.xian.technology/node/protocol-governance) explains the rules it
shows.

## Overview

```mermaid
flowchart LR
  Validator["Validator or observer"] --> React["React console"]
  React --> API["Express governance API"]
  API --> Client["@xian-tech/client"]
  Client --> Node["Xian RPC node"]
  React --> Wallet["Xian wallet"]
  Wallet --> Node
  API --> Protocol["governance contract"]
  API --> Membership["validators contract"]
  React --> Hash["State patch hash verifier"]
```

A network has two governance layers: the `governance` contract decides about the
protocol, and the `validators` contract about the validator set. The console shows both
as one list. The server only reads. Votes and proposals go from the browser to the
connected wallet, either the browser extension or a phone through WalletConnect.

| Page | What it does |
| --- | --- |
| Overview | what needs your vote, which payouts wait and who can still cancel them (or, without a wallet, what is open), the state of the network, the next scheduled state patch and recent activity |
| Proposals | protocol and validator proposals in one list, with filters for layer, status, type, needs my vote, emergency and expiring soon, and a text search |
| Proposal | one address per proposal, for sharing: quorum track, effect and risk preview, who voted and who may, references, raw payload, and the yes, no and expire actions; for a treasury payout also where it stands, with **Pay out** and **Cancel payout** |
| Treasury | what the treasury holds, then waiting, paid and cancelled payouts |
| New proposal | a form for contract calls, state patches and all validator votes, with local checks, a preview of the exact call and a simulation before signing |
| Validators | active, candidate and past validators with power, bonds, delegation, unbonds, rewards, jail, slashing and evidence |
| State patches | scheduled patches, and a check of pasted bundle JSON against the hash on the chain |
| Rules | thresholds, delays, validator policy, registration fee, vote types and which recovery votes can never be changed |

## Quick Start

You need Node.js, a sibling checkout of
[`xian-js`](https://github.com/xian-technology/xian-js) with its packages built, and the
RPC URL of a node.

```bash
cd ../xian-js && npm install && npm run build
cd ../xian-governance-web
npm install
npm run dev
```

Open `http://127.0.0.1:4173`. In development, Express serves the API and mounts Vite for
the React app.

To use it with a real chain on your machine, start a
[localnet](https://github.com/xian-technology/xian-stack#quick-start) first:

```bash
XIAN_RPC_URL=http://127.0.0.1:37000 npm run dev
```

Set the wallet to the same chain ID and RPC URL before you vote or propose.

## Voting and Proposing

- Signing is blocked while the wallet and the console are on different chains.
- **Simulate** shows the result for the current call, network and sender. Editing any of
  them hides it. If a preflight is rejected, the console shows the chain's error before
  you decide whether to submit.
- A confirmed vote that ran out of chi offers **Vote again**. It checks eligibility,
  simulates the same choice and asks the wallet again, with the estimate plus the 2-chi
  margin. The fee of the failed transaction stays charged. Uncertain results are never
  retried automatically. If the refreshed proposal has a different network,
  layer or number, the console stops before asking the wallet to vote again.
- You can edit the next proposal while the wallet confirms the last one.
  A late confirmation still shows the transaction hash and leaves the new
  draft or page open.
- **Update policy** can limit voting power. The policy view marks
  downtime settings as inactive on Malachite, and the form leaves them out.
- Write amounts and integers directly in JSON arguments; the preview, the simulator and
  the wallet get the same exact values.
- An unbond without `next_unbond_unlock_at` is shown as **Awaiting time anchor** until a
  later finalized block provides its time. A dated unlock belongs to the earliest record,
  so check each record's own time before you claim.

[Architecture](docs/ARCHITECTURE.md#amounts-and-times) has the limits on amounts and
votes, and the [rules for state-patch hashes](docs/ARCHITECTURE.md#state-patch-hashes).

## Configuration

Copy `.env.example` to `.env` when the defaults are not enough. A variable set in the shell
wins over the file, an empty one means its default, and the server does not start with a
port or URL it cannot use.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `4173` | HTTP port |
| `XIAN_GOVERNANCE_HOST` | `127.0.0.1` | bind host; overrides `HOST`. Use an unbracketed IPv6 literal such as `::1` |
| `HOST` | unset | generic fallback for the bind host |
| `XIAN_NETWORK_ID` | `local` | stable network ID in API routes |
| `XIAN_NETWORK_NAME` | `Local Xian` | network name in the selector |
| `XIAN_CHAIN_ID` | unset | chain ID to use when the node status cannot provide one |
| `XIAN_RPC_URL` | `http://127.0.0.1:26657` | node for reads, simulation and wallet calls; bracket IPv6 literals, as in `http://[::1]:26657` |
| `XIAN_DASHBOARD_URL` | `http://127.0.0.1:8080` | link to a node dashboard |
| `XIAN_GOVERNANCE_CONTRACT` | `governance` | protocol governance contract |
| `XIAN_MEMBERSHIP_CONTRACT` | `validators` | validator contract |
| `CORS_ORIGINS` | unset (same origin) | comma-separated origins allowed to use the API; `*` allows any |
| `VITE_WALLETCONNECT_PROJECT_ID` | the shared Xian project | build-time variable from the shell, not `.env`; empty offers only the browser extension |

The loader builds one network from these variables. Several networks in one console are
not supported yet.

## API

| Route | Purpose |
| --- | --- |
| `GET /api/health` | health check |
| `GET /api/networks` | configured networks |
| `GET /api/networks/:networkId/overview` | chain status, counts and governance parameters |
| `GET /api/networks/:networkId/proposals` | proposals of both layers; `?account=` adds that viewer's eligibility |
| `GET /api/networks/:networkId/proposals/:layer/:proposalId` | one proposal, `protocol` or `validator`; also accepts `?account=` |
| `GET /api/networks/:networkId/proposals/:layer/:proposalId/votes` | votes of one proposal |
| `GET /api/networks/:networkId/policy` | validator policy, parameters, fee, vote types and immutable recovery votes |
| `GET /api/networks/:networkId/history` | recent governance events, from BDS where available |
| `GET /api/networks/:networkId/validators` | active, candidate and inactive validators |
| `GET /api/networks/:networkId/state-patches` | state patches of protocol proposals |
| `GET /api/networks/:networkId/transactions/:txHash` | receipt, or `null` while it is not confirmed |
| `POST /api/networks/:networkId/simulate` | read-only simulation through the node |

A read that the node does not answer is retried and then returned as status 502. It is
never reported as an empty list, so "no open votes" always comes from the chain.
[Chain reads](docs/ARCHITECTURE.md#chain-reads) lists the contract calls behind each
route.

## Hosting

```bash
npm run build                     # server in dist/server, client in dist/client
NODE_ENV=production npm run start
```

- Put a reverse proxy in front: the server binds to loopback by default. TLS, CSP, login
  and network access belong there, because the app has no login of its own.
- `XIAN_RPC_URL` must be reachable from the server, and the wallet must use the same
  network.
- Proposal text, links and JSON are untrusted input. The UI shows them as text and opens
  only `http` and `https` references.

## Principles

- **Validator operations, not marketing.** The first screen answers "what needs my
  vote?".
- **The wallet signs.** Users review the exact chain call there. For a wallet on the
  phone, the browser waits for the receipt through this app's API, because it has no node
  of its own to ask.
- **Read-only backend.** The server holds no keys and submits nothing.
- **Two layers, one model.** Both kinds of proposal share the types in `src/shared/`.
- **Direct reads.** State comes from the configured node. This is not a historical
  indexer.
- **The SDK contract lives in `xian-js`.** RPC and wallet behavior are not copied here.
- **Red means attention.** It marks what needs the user or went wrong. Motion shows a
  change and stops when the system asks for reduced motion.

## Key Directories

- `src/server/` — API routes, configuration, node access and the governance read model
  (`governanceService.ts`)
- `src/client/` — the React console
  - `views/` — one file per page
  - `CreateProposal.tsx`, `ProposalFields.tsx`, `proposalDraft.ts` — the proposal form and
    the step from a draft to the exact call
  - `console.tsx`, `router.ts`, `api.ts` — shared state, page addresses and API client
  - `wallet.ts`, `walletNetwork.ts` — wallet connection, voting calls and receipts
  - `styles/` — design tokens, components and motion
- `src/shared/` — API types, formatting and state-patch hashing for both sides
- `public/` — favicon and self-hosted fonts
- `tests/` — API, page, wallet flow and hash compatibility tests
- `docs/` — architecture, backlog and the original design proposal

## Validation

```bash
npm install
npm run validate        # type check, tests and production build
```

`npm run typecheck`, `npm run test` and `npm run build` run the parts on their own.

## Related Docs

- [AGENTS.md](AGENTS.md) — guidance for AI agents and contributors
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — components, chain reads and boundaries
- [docs/BACKLOG.md](docs/BACKLOG.md) — open work and follow-ups
- [docs/implementation-proposal.md](docs/implementation-proposal.md) — the original product and technical proposal
- [`xian-configs`](https://github.com/xian-technology/xian-configs) — the `governance` and `validators` contracts
- [`xian-wallet-browser`](https://github.com/xian-technology/xian-wallet-browser) — the browser wallet

## License

MIT, see [LICENSE](LICENSE).
