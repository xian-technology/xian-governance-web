import { FileCheck2, Landmark, LayoutList, LogOut, Plus, Scale, Users, Vote } from "lucide-react";
import type { ReactNode } from "react";

import type { NetworkConfig } from "../shared/types";
import { needsVote, useAccountName, useConsole, useProposals } from "./console";
import { Link } from "./Link";
import { cancelRight } from "./payouts";
import { formatAmount } from "./present";
import type { Route } from "./router";

type View = Route["view"];
type Tab = { to: Route; label: string; icon: ReactNode; views: View[] };

const TABS: Tab[] = [
  { to: { view: "overview" }, label: "Overview", icon: <LayoutList />, views: ["overview"] },
  { to: { view: "proposals" }, label: "Proposals", icon: <Vote />, views: ["proposals", "proposal"] },
  { to: { view: "validators" }, label: "Validators", icon: <Users />, views: ["validators", "validator"] },
  { to: { view: "treasury" }, label: "Treasury", icon: <Landmark />, views: ["treasury"] },
  { to: { view: "patches" }, label: "Patches", icon: <FileCheck2 />, views: ["patches", "patch"] },
  { to: { view: "rules" }, label: "Rules", icon: <Scale />, views: ["rules"] }
];

export function Masthead({
  view,
  networks,
  onNetwork
}: {
  view: View;
  networks: NetworkConfig[];
  onNetwork: (id: string) => void;
}) {
  return (
    <header className="masthead">
      <Link to={{ view: "overview" }} className="brand">
        <img src="/favicon.svg" alt="" width={30} height={30} />
        <span>Xian Governance</span>
      </Link>
      <nav className="nav" aria-label="Main">
        <Tabs view={view} />
      </nav>
      <div className="masthead-end">
        <Network networks={networks} onNetwork={onNetwork} />
        <Link to={{ view: "create" }} className="button new-proposal"><Plus size={16} /> New proposal</Link>
        <WalletButton />
      </div>
    </header>
  );
}

/** The same destinations within thumb reach on small screens. */
export function TabBar({ view }: { view: View }) {
  return (
    <nav className="tab-bar" aria-label="Main, small screens">
      <Tabs view={view} />
    </nav>
  );
}

function Tabs({ view }: { view: View }) {
  const proposals = useProposals().data?.proposals ?? [];
  const badges: Partial<Record<View, [count: number, title: string]>> = {
    proposals: [proposals.filter(needsVote).length, "Waiting for your vote"],
    treasury: [proposals.filter((proposal) => cancelRight(proposal) === "open").length, "Payouts you can cancel"]
  };
  return TABS.map(({ to, label, icon, views }) => (
    <Link key={label} to={to} aria-current={views.includes(view) ? "page" : undefined}>
      {icon}
      <span>{label}</span>
      <Badge badge={badges[to.view]} />
    </Link>
  ));
}

function Badge({ badge: [count, title] = [0, ""] }: { badge?: [count: number, title: string] }) {
  return count > 0 ? <b className="badge" title={title}>{count}</b> : null;
}

function Network({ networks, onNetwork }: { networks: NetworkConfig[]; onNetwork: (id: string) => void }) {
  const { networkId, networkName, overview } = useConsole();
  const chain = overview?.chain;
  return (
    <div className="network" title={chain?.chainId ?? undefined}>
      <span className={chain ? "pulse" : "pulse off"} key={chain?.latestHeight} />
      {networks.length > 1 ? (
        <select aria-label="Network" value={networkId} onChange={(event) => onNetwork(event.target.value)}>
          {networks.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      ) : <strong>{networkName}</strong>}
      <span className="network-height">{chain ? `Block ${formatAmount(chain.latestHeight)}` : "Not connected"}</span>
    </div>
  );
}

function WalletButton() {
  const { wallet } = useConsole();
  const nameOf = useAccountName();
  const { account, connecting, connect, disconnect } = wallet;
  if (account) {
    return (
      <>
        <button type="button" className="button wallet" title={`${account}\nReconnect or switch account`} onClick={connect} disabled={connecting}>
          <span className="wallet-dot" /> {nameOf(account)}
        </button>
        <button type="button" className="icon-button" aria-label="Disconnect wallet" title="Disconnect wallet" onClick={disconnect}>
          <LogOut size={16} />
        </button>
      </>
    );
  }
  return (
    <button type="button" className="button primary" onClick={connect} disabled={connecting}>
      {connecting ? "Connecting…" : "Connect wallet"}
    </button>
  );
}

/** Wallet problems that affect signing on every page. */
export function SessionNotices() {
  const { wallet, overview } = useConsole();
  const networkChain = overview?.chain.chainId;
  const mismatch = wallet.account && wallet.chainId && networkChain && wallet.chainId !== networkChain;
  return (
    <>
      {wallet.error ? <div className="notice error" role="alert">{walletProblem(wallet)}</div> : null}
      {mismatch ? (
        <div className="notice error" role="alert">
          Your wallet is on <strong>{wallet.chainId}</strong>, but this console shows <strong>{networkChain}</strong>.
          Before signing, switch the wallet’s network, or disconnect the wallet and connect it again.
        </div>
      ) : null}
    </>
  );
}

function walletProblem({ status, error }: { status: string; error: string | null }): string | null {
  return status === "missing"
    ? "No Xian wallet was found in this browser. Install the Xian wallet extension to vote or propose. Reading needs no wallet."
    : error;
}
