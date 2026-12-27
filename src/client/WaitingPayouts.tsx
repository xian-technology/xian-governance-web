import { formatMoment } from "./components";
import { useConsole } from "./console";
import { Link } from "./Link";
import {
  cancelRight, chainNow, isDue, payoutAmount, type PayoutProposal
} from "./payouts";
import { timeUntil } from "./present";
import { CancelTrack } from "./CancelTrack";
import { proposalReference, proposalRoute, titleTransition } from "./ProposalRow";
import { isExpiringSoon } from "../shared/format";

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
  const due = isDue(payout, now);
  const urgent = due || isExpiringSoon(payout.payableAt, now);
  return (
    <div className="proposal-row-standing">
      <strong className={urgent ? "payout-time soon" : "payout-time"}>
        {due ? dueText(payout.covered) : `Can run in ${timeUntil(payout.payableAt, now)}`}
      </strong>
      <span className="payout-date">{due ? "since" : "from"} {formatMoment(payout.payableAt)}</span>
      <CancelTrack payout={payout} />
      <CancelMark proposal={proposal} />
    </div>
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
