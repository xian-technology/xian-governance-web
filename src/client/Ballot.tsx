import { useMutation } from "@tanstack/react-query";
import { useToasts } from "@xian-tech/web-kit";
import { ArrowRight, Clock } from "lucide-react";

import type { ProposalDetail } from "../shared/types";
import { formatDateTime } from "./components";
import { needsVote, useAccountName, useConsole, useProposals, useRefreshProposals } from "./console";
import { Link } from "./Link";
import { formatAmount, quorumStanding, timeLeft } from "./present";
import { proposalRoute } from "./ProposalRow";
import { ProposalVoteActions } from "./ProposalVoteActions";
import { QuorumTrack } from "./QuorumTrack";
import { canExpire, resolveGovernanceContracts, resolveSigningChainId, submitExpire } from "./wallet";
import { ViewerStatus } from "./ViewerStatus";

/** Where the vote stands and what the connected account can do about it. */
export function Ballot({ proposal }: { proposal: ProposalDetail }) {
  const { networkId, overview, wallet } = useConsole();
  const refresh = useRefreshProposals();
  const nameOf = useAccountName();
  const open = proposal.status === "pending";
  return (
    <aside className="ballot" aria-label="Ballot">
      <p className="ballot-tally">
        <strong>{formatAmount(proposal.yesWeight)}</strong> of {formatAmount(proposal.requiredYesWeight)} needed
      </p>
      <QuorumTrack proposal={proposal} votes={proposal.votes} nameOf={nameOf} />
      <ul className="legend">
        <li className="yes">Yes {formatAmount(proposal.yesWeight)}</li>
        <li className="no">No {formatAmount(proposal.noWeight)}</li>
        <li className="waiting">Total {formatAmount(proposal.totalWeightSnapshot)}</li>
      </ul>
      {open ? <OpenLine proposal={proposal} /> : null}
      <ProposalVoteActions
        proposal={proposal}
        networkId={networkId}
        networkChainId={overview?.chain.chainId}
        contracts={resolveGovernanceContracts(overview?.network)}
        session={wallet}
        onSuccess={refresh}
      />
      {canExpire(proposal) ? <Finalize proposal={proposal} /> : <Eligibility proposal={proposal} />}
      <NextVote after={proposal} />
    </aside>
  );
}

function OpenLine({ proposal }: { proposal: ProposalDetail }) {
  return (
    <p className="ballot-line">
      {quorumStanding(proposal).sentence}.{" "}
      <span title={formatDateTime(proposal.expiresAt) ?? undefined}>{timeLeft(proposal.expiresAt)}</span>
    </p>
  );
}

function Eligibility({ proposal }: { proposal: ProposalDetail }) {
  const { wallet } = useConsole();
  return (
    <>
      <ViewerStatus proposal={proposal} account={wallet.account} />
      {!wallet.account && proposal.status === "pending" ? (
        <button type="button" className="button primary" onClick={wallet.connect} disabled={wallet.connecting}>
          Connect wallet to vote
        </button>
      ) : null}
    </>
  );
}

/** The chain keeps an expired proposal pending until an account finalizes it. */
function Finalize({ proposal }: { proposal: ProposalDetail }) {
  const { wallet, overview } = useConsole();
  const refresh = useRefreshProposals();
  const { push } = useToasts();
  const expire = useMutation({
    mutationFn: async () => {
      if (!wallet.wallet || !wallet.account) throw new Error("Connect a wallet first.");
      const chainId = resolveSigningChainId(wallet.chainId, overview?.chain.chainId);
      return submitExpire(
        wallet.wallet,
        { chainId, expectedSender: wallet.account },
        resolveGovernanceContracts(overview?.network),
        proposal.layer,
        proposal.proposalId,
      );
    },
    onSuccess: () => {
      push({ kind: "success", title: "Marked as expired", message: proposal.title });
      return refresh();
    }
  });
  return (
    <div className="vote-actions">
      <p>Voting ended without a decision. Any account can close the proposal on chain.</p>
      <button type="button" disabled={expire.isPending} className="button" onClick={() => expire.mutate()}>
        <Clock size={16} /> Mark expired
      </button>
      {expire.error ? <div className="notice error" role="alert">{expire.error.message}</div> : null}
    </div>
  );
}

function NextVote({ after }: { after: ProposalDetail }) {
  const next = useProposals().data?.proposals.find(
    (proposal) => needsVote(proposal) &&
      !(proposal.layer === after.layer && proposal.proposalId === after.proposalId),
  );
  if (!next) return null;
  return (
    <div className="next-vote">
      <span>Also needs your vote</span>
      <Link to={proposalRoute(next)}>{next.title} <ArrowRight size={16} /></Link>
    </div>
  );
}
