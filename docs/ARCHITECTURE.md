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

## Validation

```bash
npm install
npm run validate
```
