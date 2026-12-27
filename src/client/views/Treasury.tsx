import { amountUnits, sumAmounts } from "../../shared/amounts";
import { tokenName } from "../../shared/format";
import type { Holding, ProposalSummary, Treasury as TreasuryState } from "../../shared/types";
import { Empty, formatDateTime, Loading, PageHeader, Section, Status } from "../components";
import { useProposals, useTreasury } from "../console";
import { Link } from "../Link";
import { PAYOUT_DELAY, waitingPayouts, type PayoutProposal } from "../payouts";
import { formatAmount, proposalState, statusLabel } from "../present";
import { ProposalList, proposalRoute } from "../ProposalRow";
import { WaitingPayouts } from "../WaitingPayouts";

/** What the validators' treasury holds and pays. */
export function Treasury() {
  const treasury = useTreasury();
  const proposals = useProposals();
  const payouts = proposals.data?.proposals.filter(({ type }) => type === "dao_payout");
  const waiting = waitingPayouts(payouts ?? []);
  return (
    <>
      <PageHeader title="Treasury">{treasury.data ? rule(treasury.data) : "It pays what the validators approve."}</PageHeader>
      <LoadState error={treasury.error ?? proposals.error} loading={!treasury.data || !payouts} />
      {treasury.data ? <Holdings treasury={treasury.data} waiting={waiting} /> : null}
      {payouts ? <Payouts payouts={payouts} waiting={waiting} /> : null}
    </>
  );
}

function LoadState({ error, loading }: { error: Error | null; loading: boolean }) {
  if (error) return <div className="notice error" role="alert">The treasury could not be loaded. {error.message}</div>;
  return loading ? <Loading label="Loading the treasury" rows={6} /> : null;
}

function rule({ waits }: TreasuryState): string {
  return waits
    ? `It pays what the validators approve. An approved payout waits ${PAYOUT_DELAY}. Until it has run, the validators of its vote can cancel it.`
    : "On this network it pays as soon as a vote is approved.";
}

function Holdings({ treasury, waiting }: { treasury: TreasuryState; waiting: PayoutProposal[] }) {
  return (
    <Section title="Holdings">
      <table className="ledger" aria-label="Holdings">
        <thead><tr><th>Token</th><th className="number">Balance</th><th className="number">Waiting to be paid</th></tr></thead>
        <tbody>
          {treasury.holdings.map((holding) => <HoldingRow key={holding.token} holding={holding} waiting={waiting} />)}
        </tbody>
      </table>
      {treasury.unlisted > 0 ? <p className="hint">{formatAmount(treasury.unlisted)} more tokens are not listed.</p> : null}
      {treasury.indexed ? null : (
        <p className="hint">This node keeps no index, so only XIAN and the tokens of proposed payouts are listed.</p>
      )}
    </Section>
  );
}

function HoldingRow({ holding: { token, symbol, balance }, waiting }: { holding: Holding; waiting: PayoutProposal[] }) {
  const promised = sumAmounts(waiting.filter(({ payout }) => payout.token === token).map(({ payout }) => payout.amount));
  const short = balance !== null && amountUnits(promised)! > amountUnits(balance)!;
  const name = tokenName(token);
  return (
    <tr>
      <td>
        <strong>{name}</strong>
        {symbol && symbol !== name ? <small className="below">calls itself {symbol}</small> : null}
      </td>
      <td className="number">{balance === null ? "unknown" : formatAmount(balance)}</td>
      <td className={short ? "number soon" : "number"}>
        {promised === "0" ? "—" : formatAmount(promised)}
        {short ? <small className="below">more than it holds</small> : null}
      </td>
    </tr>
  );
}

function Payouts({ payouts, waiting }: { payouts: ProposalSummary[]; waiting: PayoutProposal[] }) {
  const open = payouts.filter(({ status }) => status === "pending");
  const earlier = payouts.filter((proposal) => proposal.status === "approved" && proposal.payout?.status !== "waiting");
  return (
    <>
      <Section title="Waiting payouts">
        {waiting.length > 0 ? <WaitingPayouts payouts={waiting} /> : <Empty>No payout is waiting.</Empty>}
      </Section>
      {open.length > 0 ? <Section title="Up for a vote"><ProposalList proposals={open} /></Section> : null}
      <Section title="Earlier payouts">
        {earlier.length > 0 ? <Earlier payouts={earlier} /> : <Empty>The treasury has not paid anything yet.</Empty>}
      </Section>
    </>
  );
}

function Earlier({ payouts }: { payouts: ProposalSummary[] }) {
  return (
    <table className="ledger" aria-label="Earlier payouts">
      <thead><tr><th>Payout</th><th>Status</th><th className="when">Proposed</th></tr></thead>
      <tbody>
        {payouts.map((proposal) => (
          <tr key={proposal.proposalId}>
            <td><Link to={proposalRoute(proposal)} className="row-link">{proposal.title}</Link></td>
            <td><Status status={proposalState(proposal)}>{statusLabel(proposal)}</Status></td>
            <td className="when">{formatDateTime(proposal.createdAt) ?? "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
