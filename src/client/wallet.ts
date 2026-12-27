import {
  assertSendCallSucceeded,
  sendingFailure,
  UnconfirmedError,
  useXianWallet,
  type CallIntent,
  type SendCallResult,
  type WalletState
} from "@xian-tech/web-kit";
import type { InjectedXianWallet } from "@xian-tech/provider";

import { isPastExpiry, isRecord } from "../shared/format";
import type {
  GovernanceLayer,
  NetworkConfig,
  ProposalDetail,
  ProposalSummary
} from "../shared/types";

export { useXianWallet };
export type { WalletState };

export type GovernanceContracts = Pick<
  NetworkConfig,
  "governanceContract" | "membershipContract"
>;

const DEFAULT_GOVERNANCE_CONTRACTS: GovernanceContracts = {
  governanceContract: "governance",
  membershipContract: "validators"
};

export function resolveGovernanceContracts(
  contracts?: Partial<GovernanceContracts> | null,
): GovernanceContracts {
  return {
    governanceContract:
      contracts?.governanceContract || DEFAULT_GOVERNANCE_CONTRACTS.governanceContract,
    membershipContract:
      contracts?.membershipContract || DEFAULT_GOVERNANCE_CONTRACTS.membershipContract
  };
}

export function canVote(
  proposal: Pick<ProposalSummary, "status" | "viewer" | "expiresAt"> &
    Partial<Pick<ProposalDetail, "votes">>,
  account: string | null,
): boolean {
  // The chain keeps an expired proposal "pending" until someone finalizes
  // it, but rejects every vote once its expiry has passed.
  if (!account || proposal.status !== "pending" || canExpire(proposal)) {
    return false;
  }
  // Prefer the server-computed viewer state; fall back to the vote matrix
  // when present (proposal detail) for resilience.
  if (proposal.viewer && proposal.viewer.account === account) {
    return proposal.viewer.eligible;
  }
  const record = proposal.votes?.find((vote) => vote.voter === account);
  return Boolean(record && BigInt(record.weight) > 0n && record.vote === null);
}

/**
 * A pending proposal whose expiry has passed can be finalized to `expired`
 * on-chain by anyone via `expire_proposal` / `expire_vote`.
 */
export function canExpire(
  proposal: Pick<ProposalSummary, "status" | "expiresAt">,
): boolean {
  return proposal.status === "pending" && isPastExpiry(proposal.expiresAt);
}

export class ChainMismatchError extends Error {
  constructor(readonly walletChainId: string, readonly networkChainId: string) {
    super(
      `Wallet is connected to chain "${walletChainId}", but this network is ` +
        `"${networkChainId}". Switch the wallet network before signing.`,
    );
    this.name = "ChainMismatchError";
  }
}

/**
 * Pin the chain id before any signing flow. If the connected wallet's chain
 * differs from the network the user is viewing, or that network's chain id is
 * not known yet, refuse to build the call so a vote/proposal can never land on
 * the wrong chain.
 */
export function resolveSigningChainId(
  walletChainId: string | null,
  networkChainId: string | null | undefined,
): string {
  if (!walletChainId) {
    throw new Error("connect wallet first");
  }
  if (!networkChainId) {
    throw new Error("The network chain id is not known yet; wait for chain status before signing.");
  }
  if (walletChainId !== networkChainId) {
    throw new ChainMismatchError(walletChainId, networkChainId);
  }
  return networkChainId;
}

type SigningContext = Required<Pick<CallIntent, "chainId" | "expectedSender">>;

/**
 * Submit a governance call through the injected wallet and fail unless the
 * transaction executed successfully in a committed block. The provider resolves
 * (rather than rejects) on CheckTx rejection and on failed execution. An
 * UnconfirmedError means that the transaction may still have run.
 */
export async function sendGovernanceCall(
  wallet: InjectedXianWallet,
  intent: CallIntent & SigningContext,
): Promise<SendCallResult> {
  const submission = await wallet
    .sendCall(intent, { mode: "checktx", waitForTx: true })
    .catch((error: unknown) => { throw sendingFailure(error); });
  const receipt = submission.receipt;
  const reason = receipt?.message;
  // The provider can return the decoded VM execution object as its message.
  const result = receipt && isRecord(reason) && typeof reason.result === "string"
    ? { ...submission, receipt: { ...receipt, message: reason.result } }
    : submission;
  try {
    assertSendCallSucceeded(result);
  } catch (error) {
    if (error instanceof UnconfirmedError) throw error;
    throw new GovernanceCallError((error as Error).message, result);
  }
  return result;
}

/** Retain the receipt so retry eligibility never depends on error wording alone. */
export class GovernanceCallError extends Error {
  constructor(message: string, readonly result: SendCallResult) {
    super(message);
    this.name = "GovernanceCallError";
  }
}

export function isConfirmedOutOfChi(error: unknown): boolean {
  if (!(error instanceof GovernanceCallError)) return false;
  const result = error.result;
  const reason = result.receipt?.message;
  return result.finalized === true &&
    result.receipt?.success === false && typeof reason === "string" && /out of chi/i.test(reason);
}

export async function submitExpire(
  wallet: InjectedXianWallet,
  context: SigningContext,
  contracts: GovernanceContracts,
  layer: GovernanceLayer,
  proposalId: number,
) {
  const call = expireCallFor(layer, proposalId, contracts);
  return sendGovernanceCall(wallet, { ...context, ...call });
}

export function voteCallFor(
  layer: GovernanceLayer,
  proposalId: number,
  support: boolean,
  contracts: GovernanceContracts,
) {
  if (layer === "protocol") {
    return {
      contract: contracts.governanceContract,
      function: "vote",
      kwargs: { proposal_id: proposalId, support }
    };
  }
  return {
    contract: contracts.membershipContract,
    function: "vote",
    kwargs: { proposal_id: proposalId, vote: support ? "yes" : "no" }
  };
}

export type PayoutAction = "pay" | "cancel";

/** The treasury is always the contract `dao`; `validators` imports it by this name. */
export function payoutCallFor(action: PayoutAction, proposalId: number) {
  return {
    contract: "dao",
    function: action === "pay" ? "pay" : "cancel_payout",
    kwargs: { proposal_id: proposalId }
  };
}

function expireCallFor(
  layer: GovernanceLayer,
  proposalId: number,
  contracts: GovernanceContracts,
) {
  if (layer === "protocol") {
    return {
      contract: contracts.governanceContract,
      function: "expire_proposal",
      kwargs: { proposal_id: proposalId }
    };
  }
  return {
    contract: contracts.membershipContract,
    function: "expire_vote",
    kwargs: { proposal_id: proposalId }
  };
}
