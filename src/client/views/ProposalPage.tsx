import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";

import type { GovernanceLayer, ProposalDetail, ProposalSummary, VoteRecord } from "../../shared/types";
import { getProposal } from "../api";
import { Ballot } from "../Ballot";
import { CopyButton, Empty, formatDateTime, Loading, ReferenceLinks, Section, Status } from "../components";
import { useAccountName, useConsole, useMonikers, useProposals } from "../console";
import { HistoryEvents } from "../HistoryEvents";
import { Link } from "../Link";
import { contentRows, formatAmount, humanize, proposalState, statusLabel, typeLabel } from "../present";
import { PayoutOutlook } from "../PayoutChecks";
import { PayoutPanel } from "../PayoutPanel";
import { proposalEffect } from "../proposalEffect";
import { proposalReference, titleTransition } from "../ProposalRow";
import { sortVotes } from "../QuorumTrack";

export function ProposalPage({ layer, proposalId }: { layer: GovernanceLayer; proposalId: number }) {
  const { networkId, wallet } = useConsole();
  const { data: detail, error } = useQuery({
    queryKey: ["proposal", networkId, layer, proposalId, wallet.account],
    queryFn: () => getProposal(networkId, layer, proposalId, wallet.account)
  });
  // The list already knows the headline facts; show them while the votes load.
  const listed = useProposals().data?.proposals.find(
    (proposal) => proposal.layer === layer && proposal.proposalId === proposalId,
  );
  const proposal = detail ?? listed;
  return (
    <article>
      <Link to={{ view: "proposals" }} className="back"><ArrowLeft size={16} /> Proposals</Link>
      {proposal ? <ProposalHeader proposal={proposal} /> : null}
      {error ? <LoadError reference={proposalReference({ layer, proposalId })} message={error.message} /> : null}
      {detail ? <ProposalBody proposal={detail} /> : null}
      {!detail && !error ? <Loading label="Loading proposal" rows={5} /> : null}
    </article>
  );
}

function LoadError({ reference, message }: { reference: string; message: string }) {
  return (
    <div className="notice error" role="alert">
      <strong>{reference} could not be loaded.</strong> Check the number, or try again when the node answers. {message}
    </div>
  );
}

function ProposalHeader({ proposal }: { proposal: ProposalSummary }) {
  return (
    <header className="proposal-header">
      <div className="proposal-header-meta">
        <Status status={proposalState(proposal)}>{statusLabel(proposal)}</Status>
        {proposal.emergency ? <span className="flag">Emergency</span> : null}
        <span>{typeLabel(proposal.type)}</span>
        <span>{proposalReference(proposal)}</span>
      </div>
      <h1 style={titleTransition(proposal)}>{proposal.title}</h1>
      <p className="lede">{proposalEffect(proposal)}</p>
    </header>
  );
}

function ProposalBody({ proposal }: { proposal: ProposalDetail }) {
  const { payout } = proposal;
  const state = proposalState(proposal);
  return (
    <div className="with-ballot">
      <div className="ballot-column">
        {payout ? <PayoutPanel proposal={{ ...proposal, payout }} /> : null}
        <Ballot proposal={proposal} />
      </div>
      <div className="proposal-body">
        {proposal.type === "dao_payout" && ["pending", "payout_waiting"].includes(state) ? (
          <PayoutOutlook proposal={proposal} />
        ) : null}
        {state === "paid" && !payout ? (
          <p className="summary">On this network the payout was paid when the vote was approved.</p>
        ) : null}
        <About proposal={proposal} />
        <Contents proposal={proposal} />
        <Votes votes={proposal.votes} cancelledBy={payout?.cancelledBy} />
        <Timeline proposal={proposal} />
      </div>
    </div>
  );
}

function About({ proposal }: { proposal: ProposalDetail }) {
  const nameOf = useAccountName();
  const { summary, title, proposer, createdAt } = proposal;
  return (
    <Section
      title="About"
      aside={<CopyButton value={window.location.href} label="Copy link" />}
    >
      {summary && summary !== title ? <p className="summary">{summary}</p> : null}
      <p className="byline">
        Proposed by <strong title={proposer ?? undefined}>{nameOf(proposer)}</strong>
        {createdAt ? ` on ${formatDateTime(createdAt)}` : ""}.
      </p>
      <ReferenceLinks uri={proposal.uri} summary={summary} />
    </Section>
  );
}

function Contents({ proposal }: { proposal: ProposalDetail }) {
  const monikers = useMonikers();
  const raw = JSON.stringify(proposal.payload, null, 2);
  return (
    <Section title="What it contains" aside={<CopyButton value={raw} label="Copy JSON" />}>
      <dl className="payload">
        {contentRows(proposal).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {monikers.get(value) ? <strong>{monikers.get(value)}</strong> : null}
              <code>{value}</code>
            </dd>
          </div>
        ))}
      </dl>
      <details>
        <summary>Raw payload</summary>
        <pre>{raw}</pre>
      </details>
    </Section>
  );
}

function Votes({ votes, cancelledBy = [] }: { votes: VoteRecord[]; cancelledBy?: string[] }) {
  const nameOf = useAccountName();
  const { wallet } = useConsole();
  const cast = votes.filter(({ vote }) => vote).length;
  return (
    <Section title="Votes" aside={<span>{cast} of {votes.length} cast</span>}>
      {votes.length === 0 ? <Empty>The node returned no voter records.</Empty> : (
        <table className="ledger">
          <thead>
            <tr><th>Validator</th><th>Vote</th><th className="number">Weight</th><th className="when">When</th></tr>
          </thead>
          <tbody>
            {sortVotes(votes).map((vote) => (
              <tr key={vote.voter}>
                <td title={vote.voter}>
                  {nameOf(vote.voter)}
                  {vote.voter === wallet.account ? <small> (you)</small> : null}
                </td>
                <td>
                  <VoteChoice vote={vote} />
                  {cancelledBy.includes(vote.voter) ? <small className="below">cancelled the payout</small> : null}
                </td>
                <td className="number">{formatAmount(vote.weight)}</td>
                <td className="when">{formatDateTime(vote.votedAt) ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}

function VoteChoice({ vote }: { vote: VoteRecord }) {
  const missing = BigInt(vote.weight) > 0n ? "Not voted" : "Ineligible";
  return (
    <span className={`choice ${vote.vote ?? "waiting"}`}>
      {vote.vote ? humanize(vote.vote) : missing}
    </span>
  );
}

function Timeline({ proposal }: { proposal: ProposalDetail }) {
  const events = proposal.timeline ?? [];
  return (
    <Section title="Timeline">
      {events.length > 0 ? <HistoryEvents events={events} /> : (
        <Empty>
          {proposal.historyAvailable === false
            ? "This node keeps no event history."
            : "No events are recorded for this proposal yet."}
        </Empty>
      )}
    </Section>
  );
}
