import { formatMoment } from "./components";
import { useConsole } from "./console";
import { Link } from "./Link";
import { cancelRight, chainNow, payoutAmount, type PayoutProposal } from "./payouts";
import { timeUntil } from "./present";
import { CancelTrack } from "./CancelTrack";
import { proposalReference, proposalRoute, titleTransition } from "./ProposalRow";
import { isExpiringSoon, isPastExpiry } from "../shared/format";
import type { Payout } from "../shared/types";

/** Payouts that can still be cancelled, as prominent as votes that are open. */
export function WaitingPayouts({ payouts }: { payouts: PayoutProposal[] }) {
  return (
    <ul className="proposal-list" aria-label="Waiting payouts">
      {payouts.map((proposal) => <PayoutRow key={proposal.proposalId} proposal={proposal} />)}
    </ul>
  );
}

function PayoutRow({ proposal }: { proposal: PayoutProposal }) {
  const { payout } = proposal;
  return (
    <li className="proposal-row open">
      <div className="proposal-row-main">
        <h3 style={titleTransition(proposal)}>
          <Link to={proposalRoute(proposal)} className="row-link">{payoutAmount(payout)}</Link>
        </h3>
        <p>to <code>{payout.to}</code></p>
        <p className="proposal-row-meta">
          <span>Payout from the treasury</span>
          <span>{proposalReference(proposal)}</span>
        </p>
      </div>
      <Standing proposal={proposal} />
    </li>
  );
}

function Standing({ proposal }: { proposal: PayoutProposal }) {
  const now = chainNow(useConsole().overview?.chain);
  const { payout } = proposal;
  return (
    <div className="proposal-row-standing">
      <PayoutTime payout={payout} now={now} />
      <CancelTrack payout={payout} />
      <CancelMark proposal={proposal} />
    </div>
  );
}

function PayoutTime({ payout: { payableAt, covered }, now }: { payout: Payout; now: number }) {
  if (payableAt === null) return <strong className="payout-time">The wait starts with the next block</strong>;
  const due = isPastExpiry(payableAt, now);
  const urgent = due || isExpiringSoon(payableAt, now);
  return (
    <>
      <strong className={urgent ? "payout-time soon" : "payout-time"}>
        {due ? dueText(covered) : `Can run in ${timeUntil(payableAt, now)}`}
      </strong>
      <span className="payout-date">{due ? "since" : "from"} {formatMoment(payableAt)}</span>
    </>
  );
}

function dueText(covered: boolean | null): string {
  return covered === false ? "Due, but the treasury holds too little" : "Can run now";
}

function CancelMark({ proposal }: { proposal: PayoutProposal }) {
  const right = cancelRight(proposal);
  if (right === "open") return <span className="needs-vote">You can cancel it</span>;
  return right === "used" ? <span className="payout-date">You cancelled it</span> : null;
}
