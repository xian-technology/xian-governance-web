import type { ProposalSummary } from "../shared/types";
import { formatDateTime, Status } from "./components";
import { needsVote } from "./console";
import { isExpiringSoon } from "../shared/format";
import { Link } from "./Link";
import { proposalState, quorumStanding, statusLabel, timeAgo, timeLeft, typeLabel } from "./present";
import { proposalEffect } from "./proposalEffect";
import { QuorumTrack } from "./QuorumTrack";
import type { Route } from "./router";

export function proposalRoute({ layer, proposalId }: Pick<ProposalSummary, "layer" | "proposalId">): Route {
  return { view: "proposal", layer, proposalId };
}

/** Lets the title travel between a list and the proposal's own page. */
export function titleTransition({ layer, proposalId }: Pick<ProposalSummary, "layer" | "proposalId">) {
  return { viewTransitionName: `proposal-${layer}-${proposalId}` };
}

export function proposalReference({ layer, proposalId }: Pick<ProposalSummary, "layer" | "proposalId">) {
  return `${layer === "protocol" ? "Protocol" : "Validator"} proposal #${proposalId}`;
}

export function ProposalList({ proposals }: { proposals: ProposalSummary[] }) {
  return (
    <ul className="proposal-list">
      {proposals.map((proposal) => (
        <ProposalRow key={`${proposal.layer}-${proposal.proposalId}`} proposal={proposal} />
      ))}
    </ul>
  );
}

function ProposalRow({ proposal }: { proposal: ProposalSummary }) {
  const open = proposal.status === "pending";
  return (
    <li className={open ? "proposal-row open" : "proposal-row"}>
      <div className="proposal-row-main">
        <h3 style={titleTransition(proposal)}>
          <Link to={proposalRoute(proposal)} className="row-link">
            {proposal.title}
          </Link>
        </h3>
        {open ? <p>{proposalEffect(proposal)}</p> : null}
        <p className="proposal-row-meta">
          {proposal.emergency ? <span className="flag">Emergency</span> : null}
          <span>{typeLabel(proposal.type)}</span>
          <span>{proposalReference(proposal)}</span>
        </p>
      </div>
      {open ? <OpenStanding proposal={proposal} /> : <Outcome proposal={proposal} />}
    </li>
  );
}

function OpenStanding({ proposal }: { proposal: ProposalSummary }) {
  return (
    <div className="proposal-row-standing">
      <QuorumTrack proposal={proposal} />
      <div className="standing-line">
        <span>{quorumStanding(proposal).sentence}</span>
        <span className={isExpiringSoon(proposal.expiresAt) ? "soon" : ""} title={formatDateTime(proposal.expiresAt) ?? undefined}>
          {timeLeft(proposal.expiresAt)}
        </span>
      </div>
      {needsVote(proposal) ? <span className="needs-vote">Needs your vote</span> : null}
    </div>
  );
}

function Outcome({ proposal }: { proposal: ProposalSummary }) {
  return (
    <div className="proposal-row-outcome">
      <Status status={proposalState(proposal)}>{statusLabel(proposal)}</Status>
      <span>{quorumStanding(proposal).sentence}</span>
      <span title={formatDateTime(proposal.createdAt) ?? undefined}>{timeAgo(proposal.createdAt)}</span>
    </div>
  );
}
