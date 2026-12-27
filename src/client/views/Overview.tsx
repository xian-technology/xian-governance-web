import { useQuery } from "@tanstack/react-query";

import type { GovernanceOverview, ProposalSummary } from "../../shared/types";
import { getHistory, getStatePatches } from "../api";
import { Empty, Fact, Facts, Loading, PageHeader, Section } from "../components";
import { needsVote, useConsole, useProposals, useValidators } from "../console";
import { HistoryEvents } from "../HistoryEvents";
import { Link } from "../Link";
import { waitingPayouts } from "../payouts";
import { formatAmount } from "../present";
import { byUrgency } from "../proposalFilters";
import { ProposalList } from "../ProposalRow";
import { WaitingPayouts } from "../WaitingPayouts";

const RECENT_DECISIONS = 5;
const RECENT_EVENTS = 8;

export function Overview() {
  const { wallet, overview } = useConsole();
  const { data, error } = useProposals();
  if (!data) {
    return error ? <Unavailable /> : <Loading label="Loading proposals" rows={5} />;
  }
  const open = data.proposals.filter(({ status }) => status === "pending").sort(byUrgency);
  const waiting = open.filter(needsVote);
  const others = open.filter((proposal) => !needsVote(proposal));
  const payouts = waitingPayouts(data.proposals);
  const decided = data.proposals
    .filter(({ status, payout }) => status !== "pending" && payout?.status !== "waiting")
    .slice(0, RECENT_DECISIONS);
  const urgent = waiting.length + payouts.length > 0;
  return (
    <>
      <PageHeader title={headline(payouts.length, waiting.length, open.length, wallet.account)}>
        <Standing />
      </PageHeader>
      <div className="with-aside">
        <div>
          {payouts.length > 0 ? <WaitingPayouts payouts={payouts} /> : null}
          {waiting.length > 0 ? <ProposalList proposals={waiting} /> : null}
          {others.length > 0 ? <OtherOpen proposals={others} titled={urgent} /> : null}
          <Section title="Recently decided" aside={<Link to={{ view: "proposals" }}>All proposals</Link>}>
            {decided.length > 0 ? <ProposalList proposals={decided} /> : <Empty>No proposal has been decided yet.</Empty>}
          </Section>
        </div>
        <aside>
          {overview ? <NetworkFacts overview={overview} /> : null}
          <Activity />
        </aside>
      </div>
    </>
  );
}

function headline(payouts: number, waiting: number, open: number, account: string | null): string {
  const urgent = [
    counted(payouts, "payout is waiting", "payouts are waiting"),
    counted(waiting, "proposal needs your vote", "proposals need your vote")
  ].filter(Boolean);
  if (urgent.length > 0) return urgent.join(", ");
  if (account && open > 0) return "Nothing is waiting for your vote";
  if (open === 0) return "No open votes right now";
  return counted(open, "proposal is open for voting", "proposals are open for voting");
}

function counted(count: number, one: string, many: string): string {
  if (count === 0) return "";
  return count === 1 ? `1 ${one}` : `${count} ${many}`;
}

/** Who the visitor is here: a voter with weight, a connected account, or an observer. */
function Standing() {
  const { wallet, overview } = useConsole();
  const validators = useValidators().data;
  if (!wallet.account) return "Anyone can follow governance here. Voting takes an active validator’s wallet.";
  if (!validators) return null;
  const self = validators.active.find(({ account }) => account === wallet.account);
  if (!self) return "This account is not an active validator, so it can follow proposals but not vote.";
  return `You vote as ${self.moniker || "an active validator"} with ${formatAmount(self.power)} of ${formatAmount(overview?.totalVotingWeight)} voting weight.`;
}

function OtherOpen({ proposals, titled }: { proposals: ProposalSummary[]; titled: boolean }) {
  const list = <ProposalList proposals={proposals} />;
  return titled ? <Section title="Other open proposals">{list}</Section> : list;
}

function Unavailable() {
  return (
    <PageHeader title="Governance state is unavailable">
      The network node did not answer. This page retries every few seconds.
    </PageHeader>
  );
}

function NetworkFacts({ overview }: { overview: GovernanceOverview }) {
  const { chain } = overview;
  return (
    <Section title="Network">
      <Facts>
        <Fact label="Latest block">
          <span key={chain.latestHeight} className="tick">{formatAmount(chain.latestHeight)}</span>
        </Fact>
        <Fact label="Active validators">{overview.activeValidators}</Fact>
        <Fact label="Voting weight">{formatAmount(overview.totalVotingWeight)}</Fact>
        <Fact label="Ending within 48 h">{overview.expiringSoon}</Fact>
        <Fact label="Scheduled patches">
          {overview.scheduledPatches > 0
            ? <Link to={{ view: "patches" }}>{overview.scheduledPatches}</Link>
            : 0}
          <NextPatch height={chain.latestHeight} />
        </Fact>
      </Facts>
    </Section>
  );
}

function NextPatch({ height }: { height: number | string | null }) {
  const { networkId } = useConsole();
  const patches = useQuery({
    queryKey: ["patches", networkId],
    queryFn: () => getStatePatches(networkId)
  }).data?.patches ?? [];
  const waits = patches
    .filter(({ status, activationHeight }) => status === "approved" && activationHeight != null)
    .map(({ activationHeight }) => BigInt(activationHeight!) - BigInt(height ?? 0))
    .filter((blocks) => blocks > 0n);
  if (height == null || waits.length === 0) return null;
  const next = waits.reduce((nearest, blocks) => (blocks < nearest ? blocks : nearest));
  return <small>next in {formatAmount(next)} blocks</small>;
}

function Activity() {
  const { networkId } = useConsole();
  const { data } = useQuery({ queryKey: ["history", networkId], queryFn: () => getHistory(networkId) });
  if (!data) return null;
  return (
    <Section title="Activity">
      {data.available ? null : <Empty>This node keeps no event history.</Empty>}
      {data.available && data.events.length === 0 ? <Empty>No governance events yet.</Empty> : null}
      <HistoryEvents events={data.events.slice(0, RECENT_EVENTS)} linked />
    </Section>
  );
}
