export type GovernanceLayer = "protocol" | "validator";

/**
 * Every status a proposal can have on chain. The node, not the contract, sets
 * `scheduled`, `applied`, `cancelled` and `refused` on approved protocol changes.
 */
export const PROPOSAL_STATUSES = [
  "pending",
  "approved",
  "executed",
  "scheduled",
  "applied",
  "cancelled",
  "refused",
  "rejected",
  "expired"
] as const;

export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number] | "unknown";

export interface NetworkConfig {
  id: string;
  name: string;
  chainId?: string;
  rpcUrl: string;
  dashboardUrl?: string;
  governanceContract: string;
  membershipContract: string;
}

export interface ChainStatus {
  chainId: string | null;
  latestHeight: number | string | null;
  /** The clock of the chain. Contracts compare their dates with it. */
  latestBlockTime: string | null;
  catchingUp: boolean | null;
  nodeMoniker: string | null;
}

/** How a confirmed transaction ended. */
export interface Receipt {
  success: boolean;
  message: unknown;
  txHash: string;
}

export interface ValidatorRecord {
  account: string;
  moniker?: string | null;
  status?: string | null;
  active: boolean;
  jailed?: boolean;
  jailReason?: string | null;
  lastJailedAt?: string | null;
  lastUnjailedAt?: string | null;
  totalSlashed?: number | string | null;
  lastSlashedAt?: string | null;
  lastEvidenceId?: string | null;
  lastEvidenceType?: string | null;
  lastEvidenceHeight?: number | string | null;
  lastEvidenceAt?: string | null;
  power: number | string;
  requestedPower?: number | string | null;
  rewardKey?: string | null;
  networkEndpoint?: string | null;
  metadataUri?: string | null;
  /** The part of the self bond that genesis gave and that still can't be taken out. */
  lockedBonus?: number | string | null;
  lockedBonusUntil?: string | null;
  selfBond?: number | string | null;
  totalDelegated?: number | string | null;
  totalBond?: number | string | null;
  commissionBps?: number | null;
  delegatorCount?: number | string | null;
  pendingUnbondCount?: number | string | null;
  pendingUnbondTotal?: number | string | null;
  nextUnbondUnlockAt?: string | null;
  pendingRegistration?: boolean;
  pendingLeaveAt?: string | null;
  lastRebalanceEpoch?: number | string | null;
  eligibleAtEpoch?: number | string | null;
  selectionEligibleAtLastRebalance?: boolean;
  registeredAt?: string | null;
  joinedAt?: string | null;
  leftAt?: string | null;
}

export interface VoteRecord {
  proposalId: number;
  layer: GovernanceLayer;
  voter: string;
  vote: "yes" | "no" | null;
  weight: number | string;
  txHash?: string | null;
  blockHeight?: number | null;
  votedAt?: string | null;
}

/**
 * Per-account view of a proposal, computed server-side from the snapshotted
 * vote matrix when a viewer account is supplied. Lets the UI answer
 * "can this connected validator still act on this proposal?" without
 * re-deriving eligibility from raw state on the client.
 */
export interface ProposalViewerState {
  account: string;
  eligible: boolean;
  hasVoted: boolean;
  vote: "yes" | "no" | null;
  weight: number | string;
  isProposer: boolean;
}

export const PAYOUT_STATUSES = ["waiting", "paid", "cancelled"] as const;

/** A payment from the treasury that an approved vote started and that waits before it can run. */
export interface Payout {
  status: (typeof PAYOUT_STATUSES)[number];
  /** The contract of the token. */
  token: string;
  amount: number | string;
  to: string;
  /** When the wait ends; null until the block after the approval has started it. */
  payableAt: string | null;
  /** Voting weight that cancelled so far, and how much of it cancels the payout. */
  cancelledWeight: number | string;
  cancellingWeight: number | string;
  cancelledBy: string[];
  /** Whether the treasury holds enough right now; null when that can't be read. */
  covered: boolean | null;
}

export interface Holding {
  /** The contract of the token. */
  token: string;
  /** What the token calls itself. Any contract can use any symbol. */
  symbol: string | null;
  balance: number | string | null;
}

export interface Treasury {
  /** Approved payouts wait and can be cancelled. Older networks pay at once. */
  waits: boolean;
  /** Without an index the holdings are only XIAN and the tokens of proposed payouts. */
  indexed: boolean;
  holdings: Holding[];
  /** Further tokens that the index knows and that are not in the list. */
  unlisted: number;
}

export interface RecipientCheck {
  kind: "account" | "contract";
  known: boolean;
  /** An address of the time before new keys, which nobody can spend from on this network. */
  old?: true;
}

export interface GovernanceHistoryEvent {
  id?: number | null;
  layer: GovernanceLayer | "unknown";
  proposalId?: number | null;
  contract: string | null;
  event: string;
  title: string;
  txHash?: string | null;
  blockHeight?: number | null;
  createdAt?: string | null;
  actor?: string | null;
  data: Record<string, unknown>;
}

export interface ProposalSummary {
  networkId: string;
  layer: GovernanceLayer;
  proposalId: number;
  kind: string;
  type: string;
  title: string;
  summary: string;
  status: ProposalStatus;
  proposer?: string | null;
  createdAt?: string | null;
  expiresAt?: string | null;
  yesVotes: number;
  noVotes: number;
  yesWeight: number | string;
  noWeight: number | string;
  requiredYesVotes: number;
  requiredYesWeight: number | string;
  totalWeightSnapshot: number | string;
  emergency?: boolean;
  patchId?: string | null;
  activationHeight?: number | string | null;
  /** The protocol number a protocol upgrade or cancellation is about. */
  protocol?: number | string | null;
  targetContract?: string | null;
  targetFunction?: string | null;
  arg?: unknown;
  /** Only on an approved `dao_payout` whose payout waits, or waited, after the vote. */
  payout?: Payout | null;
  historyAvailable?: boolean;
  lastEventAt?: string | null;
  lastTxHash?: string | null;
  lastBlockHeight?: number | null;
  eventCount?: number;
  viewer?: ProposalViewerState | null;
}

export interface ProposalDetail extends ProposalSummary {
  votes: VoteRecord[];
  payload: unknown;
  timeline?: GovernanceHistoryEvent[];
  uri?: string | null;
  bundleHash?: string | null;
  approvedAt?: string | null;
  executedAt?: string | null;
  result?: unknown;
}

export interface StatePatchRecord {
  patchId: string;
  proposalId: number;
  status: string;
  summary?: string | null;
  uri?: string | null;
  bundleHash?: string | null;
  activationHeight?: number | string | null;
  emergency?: boolean;
  createdAt?: string | null;
  approvedAt?: string | null;
  appliedAtNanos?: number | string | null;
  appliedBlockHeight?: number | string | null;
  appliedBlockHash?: string | null;
  executionHash?: string | null;
}

/**
 * Protocol-governance parameters read from `governance.metadata`, plus the
 * derived approval ratios. Used by the create-proposal wizard to validate
 * state-patch and protocol-upgrade activation heights and to display thresholds.
 */
export interface GovernanceParameters {
  approvalThresholdNumerator: number | string | null;
  approvalThresholdDenominator: number | string | null;
  emergencyThresholdNumerator: number | string | null;
  emergencyThresholdDenominator: number | string | null;
  proposalExpiryDays: number | string | null;
  minPatchDelayBlocks: number | string | null;
  emergencyPatchDelayBlocks: number | string | null;
  minUpgradeDelayBlocks: number | string | null;
  emergencyUpgradeDelayBlocks: number | string | null;
}

export interface NetworkPolicy {
  membership: Record<string, unknown> | null;
  governance: GovernanceParameters;
  registrationFee: number | string | null;
  voteTypes: string[];
  recoveryVoteTypes: string[];
}

export interface GovernanceOverview {
  network: NetworkConfig;
  chain: ChainStatus;
  activeValidators: number;
  totalVotingWeight: number | string;
  pendingProposals: number;
  expiringSoon: number;
  scheduledPatches: number;
  governance: GovernanceParameters;
}

export interface ProposalListResponse {
  proposals: ProposalSummary[];
}

export interface ValidatorListResponse {
  active: ValidatorRecord[];
  candidates: ValidatorRecord[];
  inactive: ValidatorRecord[];
}

export interface StatePatchListResponse {
  patches: StatePatchRecord[];
}

export interface GovernanceHistoryResponse {
  available: boolean;
  events: GovernanceHistoryEvent[];
}
