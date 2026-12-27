import { useMutation } from "@tanstack/react-query";
import type { InjectedXianWallet } from "@xian-tech/provider";
import { Check, X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ProposalDetail } from "../shared/types";
import { SendingProblem } from "./components";
import {
  canVote, isConfirmedOutOfChi, resolveSigningChainId, sendGovernanceCall,
  voteCallFor, type GovernanceContracts
} from "./wallet";
import { prepareVoteRetry } from "./voteRetry";

type Props = {
  proposal: ProposalDetail;
  networkId: string;
  networkChainId: string | null | undefined;
  contracts: GovernanceContracts;
  session: { wallet: InjectedXianWallet | null; account: string | null; chainId: string | null };
  onSuccess: () => unknown;
};

/** A new signing context starts with no pending retry or stale error. */
export function ProposalVoteActions(props: Props) {
  const { networkId, networkChainId, proposal, session, contracts } = props;
  const scope = JSON.stringify([networkId, networkChainId, proposal.layer, proposal.proposalId,
    session.account, session.chainId, contracts.governanceContract, contracts.membershipContract]);
  return <VoteActions key={scope} {...props} />;
}

function useVoteSubmission({ proposal, networkId, networkChainId, contracts, session, onSuccess }: Props) {
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  return useMutation({
    mutationFn: async ({ support, retry = false }: { support: boolean; retry?: boolean }) => {
      if (!session.wallet || !session.account) throw new Error("connect wallet first");
      const chainId = resolveSigningChainId(session.chainId, networkChainId);
      const call = retry
        ? await prepareVoteRetry(networkId, session.account, proposal, support, contracts)
        : voteCallFor(proposal.layer, proposal.proposalId, support, contracts);
      if (!active.current) throw new Error("Wallet or proposal changed; review the vote again.");
      return sendGovernanceCall(session.wallet, { chainId, expectedSender: session.account, ...call });
    },
    // Stay pending until the page shows the new tally, so the stamp never contradicts it.
    onSuccess: async () => { if (active.current) await onSuccess(); }
  });
}

function VoteActions(props: Props) {
  const mutation = useVoteSubmission(props);
  const { proposal, session, networkChainId } = props;
  const votable = canVote(proposal, session.account);
  const retry = isConfirmedOutOfChi(mutation.error) && votable && mutation.variables;
  const cast = castVote(proposal, session.account) ?? (mutation.isSuccess ? side(mutation.variables.support) : null);
  if (cast) return <VoteStamp vote={cast} fresh={!mutation.isIdle} />;
  return <div className="vote-actions">
    {votable ? <VoteButtons ready={Boolean(networkChainId)} pending={mutation.isPending} onVote={(support) => mutation.mutate({ support })} /> : null}
    {mutation.isPending ? <p className="waiting-line" role="status">Approve the vote in your wallet, then wait for its block.</p> : null}
    {mutation.error ? <SendingProblem error={mutation.error} /> : null}
    {retry ? <RetryOffer support={retry.support} onRetry={() => mutation.mutate({ support: retry.support, retry: true })} /> : null}
  </div>;
}

function RetryOffer({ support, onRetry }: { support: boolean; onRetry: () => void }) {
  return <div className="notice">
    <p>The failed vote was not recorded. Its transaction fee was charged.
      Vote again checks eligibility, re-estimates chi, and asks for a new wallet approval.</p>
    <button type="button" className="button primary" onClick={onRetry}>
      Vote again ({support ? "Yes" : "No"})
    </button>
  </div>;
}

/** Without the network's chain ID no vote can be signed, and its arrival resets the vote state. */
function VoteButtons({ ready, pending, onVote }: { ready: boolean; pending: boolean; onVote: (support: boolean) => void }) {
  const disabled = pending || !ready;
  return <>
    <div className="vote-buttons">
      <button type="button" disabled={disabled} className="button vote-yes" onClick={() => onVote(true)}>
        <Check size={18} /> Vote yes
      </button>
      <button type="button" disabled={disabled} className="button vote-no" onClick={() => onVote(false)}>
        <X size={18} /> Vote no
      </button>
    </div>
    {ready ? null : <p className="waiting-line" role="status">Waiting for the network's chain ID.</p>}
  </>;
}

const side = (support: boolean) => support ? "yes" : "no";

function castVote({ viewer }: ProposalDetail, account: string | null) {
  return viewer && viewer.account === account ? viewer.vote : null;
}

/** The recorded vote as a seal; it is pressed onto the ballot only when just cast. */
function VoteStamp({ vote, fresh }: { vote: "yes" | "no"; fresh: boolean }) {
  return <div className={`stamp ${vote}${fresh ? " fresh" : ""}`} role="status">
    <span>Voted</span><strong>{vote}</strong>
  </div>;
}
