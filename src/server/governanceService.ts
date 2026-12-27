import type { XianIndexedEvent } from "@xian-tech/client";

import {
  amountValue,
  asNumber,
  asString,
  exactInteger,
  isExpiringSoon,
  isPastExpiry,
  isRecord,
  normalizeDate,
  timestampMicros,
  titleFromPayload
} from "../shared/format.js";
import { PROPOSAL_STATUSES } from "../shared/types.js";
import type {
  GovernanceHistoryEvent,
  GovernanceHistoryResponse,
  GovernanceLayer,
  GovernanceOverview,
  GovernanceParameters,
  Holding,
  NetworkConfig,
  NetworkPolicy,
  ProposalDetail,
  ProposalListResponse,
  ProposalStatus,
  ProposalSummary,
  ProposalViewerState,
  RecipientCheck,
  StatePatchListResponse,
  StatePatchRecord,
  Treasury,
  ValidatorListResponse,
  ValidatorRecord,
  VoteRecord,
  Receipt
} from "../shared/types.js";
import { whenRefused, XianReadClient } from "./rpc.js";
import { readHolding, readPayout, readRecipient, readTreasury, TREASURY } from "./treasury.js";
import { inactiveValidators, readMembership, readValidatorRegistry } from "./validatorRegistry.js";

/**
 * Cap how many proposal lookups run at once so a large governance history
 * does not open hundreds of simultaneous RPC sockets against a single node.
 */
const PROPOSAL_FETCH_CONCURRENCY = 4;

const GOVERNANCE_METADATA_KEYS = [
  "approval_threshold_numerator",
  "approval_threshold_denominator",
  "emergency_threshold_numerator",
  "emergency_threshold_denominator",
  "proposal_expiry_days",
  "min_patch_delay_blocks",
  "emergency_patch_delay_blocks",
  "min_upgrade_delay_blocks",
  "emergency_upgrade_delay_blocks"
] as const;

const PROTOCOL_EVENTS = [
  "ProposalSubmitted",
  "ProposalVoted",
  "ProposalApproved",
  "ProposalExecuted",
  "StatePatchScheduled",
  "ProtocolChangeApproved"
] as const;

const VALIDATOR_EVENTS = [
  "ValidatorProposalSubmitted",
  "ValidatorProposalVoted",
  "ValidatorProposalApproved",
  "ValidatorProposalRejected",
  "ValidatorProposalExpired"
] as const;

const PAYOUT_EVENT = "TreasuryPayout";
const PAYOUT_EVENT_TITLES: Record<string, string> = {
  waiting: "Payout scheduled",
  paid: "Paid out",
  cancelled: "Payout cancelled"
};

const PROPOSAL_SUMMARY_CACHE_MS = 10_000;

type ProposalFetchOptions = {
  includeVotes?: boolean;
  /** Read only this account's vote instead of every voter's. */
  voter?: string;
};

export class GovernanceService {
  private readonly clients = new Map<string, XianReadClient>();
  private readonly proposalSummaryCache = new Map<
    string,
    { expiresAt: number; promise: Promise<ProposalDetail[]> }
  >();
  /**
   * Per-network memo of whether BDS event endpoints answered. `undefined`
   * means "not probed yet". Avoids hammering a non-BDS node with the full
   * matrix of per-proposal event lookups that will always fail.
   */
  private readonly bdsAvailable = new Map<string, boolean>();

  constructor(readonly networks: NetworkConfig[]) {
    for (const network of networks) {
      this.clients.set(network.id, new XianReadClient(network));
    }
  }

  listNetworks(): NetworkConfig[] {
    return this.networks;
  }

  async overview(networkId: string): Promise<GovernanceOverview> {
    const network = this.networkById(networkId);
    const client = this.clientFor(networkId);
    const [chain, validators, proposals, governance] = await Promise.all([
      client.getChainStatus(),
      this.validators(networkId),
      this.proposalDetails(networkId, { includeVotes: false }),
      this.governanceParameters(networkId)
    ]);
    const protocol = proposals.filter((proposal) => proposal.layer === "protocol");
    const patches = await this.patchRecordsForProtocol(networkId, protocol);
    const activeValidators = validators.active.length;
    const totalVotingWeight = exactInteger(validators.active.reduce(
      (sum, validator) => sum + BigInt(validator.power),
      0n,
    )) ?? 0;
    const pending = proposals.filter(
      (proposal) => proposal.status === "pending",
    );

    return {
      network,
      chain,
      activeValidators,
      totalVotingWeight,
      pendingProposals: pending.length,
      expiringSoon: pending.filter((proposal) => isExpiringSoon(proposal.expiresAt)).length,
      scheduledPatches: patches.filter((patch) => patch.status === "approved").length,
      governance
    };
  }

  async governanceParameters(networkId: string): Promise<GovernanceParameters> {
    const client = this.clientFor(networkId);
    const network = this.networkById(networkId);
    const values = await Promise.all(
      GOVERNANCE_METADATA_KEYS.map((key) =>
        client.getState<number | string | null>(
          network.governanceContract,
          "metadata",
          [key],
        ),
      ),
    );
    const byKey = new Map(GOVERNANCE_METADATA_KEYS.map((key, index) => [key, values[index]]));
    return {
      approvalThresholdNumerator: exactInteger(byKey.get("approval_threshold_numerator")),
      approvalThresholdDenominator: exactInteger(
        byKey.get("approval_threshold_denominator"),
      ),
      emergencyThresholdNumerator: exactInteger(byKey.get("emergency_threshold_numerator")),
      emergencyThresholdDenominator: exactInteger(
        byKey.get("emergency_threshold_denominator"),
      ),
      proposalExpiryDays: exactInteger(byKey.get("proposal_expiry_days")),
      minPatchDelayBlocks: exactInteger(byKey.get("min_patch_delay_blocks")),
      emergencyPatchDelayBlocks: exactInteger(byKey.get("emergency_patch_delay_blocks")),
      minUpgradeDelayBlocks: exactInteger(byKey.get("min_upgrade_delay_blocks")),
      emergencyUpgradeDelayBlocks: exactInteger(byKey.get("emergency_upgrade_delay_blocks"))
    };
  }

  async policy(networkId: string): Promise<NetworkPolicy> {
    const client = this.clientFor(networkId);
    const network = this.networkById(networkId);
    const [membership, governance, registrationFee, voteTypes, recoveryVoteTypes] =
      await Promise.all([
        client
          .call<Record<string, unknown>>(
            network.membershipContract,
            "get_policy_config",
            {},
          )
          .catch(whenRefused(() => client.abciValue<Record<string, unknown>>("/validators_policy")))
          .catch(whenRefused(() => null)),
        this.governanceParameters(networkId),
        client.getState<number | string | null>(network.membershipContract, "registration_fee"),
        client.getState<string[] | null>(network.membershipContract, "types"),
        client
          .call<unknown[]>(network.membershipContract, "get_recovery_vote_types", {})
          .catch(whenRefused(() => []))
      ]);
    return {
      membership: isRecord(membership) ? membership : null,
      governance,
      registrationFee: amountValue(registrationFee),
      voteTypes: stringValues(voteTypes),
      recoveryVoteTypes: stringValues(recoveryVoteTypes)
    };
  }

  async proposals(
    networkId: string,
    account?: string | null,
  ): Promise<ProposalListResponse> {
    // The list path skips per-proposal BDS history lookups (the expensive
    // part); list-level history badges come from the single recent-events
    // call inside `enrichSummariesWithRecentHistory`.
    const includeVotes = Boolean(account);
    const [details, latestHeight] = await Promise.all([
      this.proposalDetails(networkId, { includeVotes, voter: account ?? undefined }),
      account ? this.latestHeight(networkId) : null
    ]);
    const summaries = details.map((detail) => toSummary(detail, account, latestHeight));
    const proposals = await this.enrichSummariesWithRecentHistory(
      networkId,
      summaries,
    );
    return {
      proposals: proposals.sort((left, right) => {
        return compareTimestamps(right.createdAt, left.createdAt) || right.proposalId - left.proposalId;
      })
    };
  }

  async history(networkId: string): Promise<GovernanceHistoryResponse> {
    return this.recentGovernanceHistory(networkId);
  }

  async proposal(
    networkId: string,
    layer: GovernanceLayer,
    proposalId: number,
    account?: string | null,
  ): Promise<ProposalDetail | null> {
    const [detail, latestHeight] = await Promise.all([
      layer === "protocol"
        ? this.protocolProposal(networkId, proposalId)
        : this.validatorProposal(networkId, proposalId),
      account ? this.latestHeight(networkId) : null
    ]);
    if (!detail) {
      return null;
    }
    return { ...detail, viewer: computeViewer(detail, detail.votes, account, latestHeight) };
  }

  /** Latest committed height, or null when the node status is unavailable. */
  private async latestHeight(networkId: string): Promise<number | string | null> {
    try {
      return (await this.clientFor(networkId).getChainStatus()).latestHeight;
    } catch {
      return null;
    }
  }

  async proposalVotes(
    networkId: string,
    layer: GovernanceLayer,
    proposalId: number,
  ): Promise<VoteRecord[]> {
    const proposal = await this.proposal(networkId, layer, proposalId);
    return proposal?.votes ?? [];
  }

  async validators(networkId: string): Promise<ValidatorListResponse> {
    const client = this.clientFor(networkId);
    const network = this.networkById(networkId);
    const [activeRaw, candidatesRaw, allRaw] = await Promise.all([
      readMembership(client, network.membershipContract, "active"),
      readMembership(client, network.membershipContract, "candidates"),
      readValidatorRegistry(client, network.membershipContract)
    ]);
    const active = activeRaw.map((record) => normalizeValidator(record, true));
    const candidates = candidatesRaw.map((record) => normalizeValidator(record, false));
    const inactive = inactiveValidators(allRaw, activeRaw, candidatesRaw)
      .map((record) => normalizeValidator(record, false));
    return { active, candidates, inactive };
  }

  async statePatches(networkId: string): Promise<StatePatchListResponse> {
    const protocol = (await this.proposalDetails(networkId, { includeVotes: false }))
      .filter((proposal) => proposal.layer === "protocol");
    const patches = await this.patchRecordsForProtocol(networkId, protocol);
    return { patches };
  }

  private async patchRecordsForProtocol(
    networkId: string,
    protocol: ProposalDetail[],
  ): Promise<StatePatchRecord[]> {
    const client = this.clientFor(networkId);
    const patchIds = protocol
      .map((proposal) => proposal.patchId)
      .filter((patchId): patchId is string => Boolean(patchId));
    const patches = await Promise.all(
      patchIds.map(async (patchId) => {
        const patch = await client
          .call<unknown>(this.networkById(networkId).governanceContract, "get_patch", { patch_id: patchId })
          .catch(whenRefused(() => null));
        return normalizePatch(patch);
      }),
    );
    return patches.filter((patch): patch is StatePatchRecord => patch !== null);
  }

  /** What the treasury holds, and how it pays. */
  async treasury(networkId: string): Promise<Treasury> {
    const proposals = await this.proposalDetails(networkId, { includeVotes: false });
    const tokens = proposals
      .filter(({ type }) => type === "dao_payout")
      .map(({ arg }) => (isRecord(arg) ? asString(arg.contract_name) : null))
      .filter((token) => token !== null);
    return readTreasury(this.clientFor(networkId), tokens);
  }

  holding(networkId: string, token: string): Promise<Holding> {
    return readHolding(this.clientFor(networkId), token);
  }

  recipient(networkId: string, name: string): Promise<RecipientCheck> {
    return readRecipient(this.clientFor(networkId), name);
  }

  receipt(networkId: string, txHash: string): Promise<Receipt | null> {
    return this.clientFor(networkId).receipt(txHash);
  }

  async simulate(
    networkId: string,
    payload: Record<string, unknown>,
  ): Promise<unknown> {
    const client = this.clientFor(networkId);
    return client.client.simulate({
      sender: String(payload.sender ?? "governance-web"),
      contract: String(payload.contract),
      function: String(payload.function),
      kwargs: isRecord(payload.kwargs) ? payload.kwargs : {}
    });
  }

  private async proposalDetails(
    networkId: string,
    options: ProposalFetchOptions = {},
  ): Promise<ProposalDetail[]> {
    if (options.includeVotes) {
      return this.fetchProposalDetails(networkId, options);
    }

    const key = networkId;
    const cached = this.proposalSummaryCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.promise;
    }

    const promise = this.fetchProposalDetails(networkId, options).catch((error) => {
      this.proposalSummaryCache.delete(key);
      throw error;
    });
    this.proposalSummaryCache.set(key, {
      expiresAt: Date.now() + PROPOSAL_SUMMARY_CACHE_MS,
      promise
    });
    return promise;
  }

  private async fetchProposalDetails(
    networkId: string,
    options: ProposalFetchOptions = {},
  ): Promise<ProposalDetail[]> {
    const [protocol, validator] = await Promise.all([
      this.protocolProposals(networkId, options),
      this.validatorProposals(networkId, options)
    ]);
    return [...protocol, ...validator];
  }

  private async protocolProposals(
    networkId: string,
    options: ProposalFetchOptions = {},
  ): Promise<ProposalDetail[]> {
    const client = this.clientFor(networkId);
    const network = this.networkById(networkId);
    const count = asNumber(
      await client.getState(network.governanceContract, "proposal_count"),
    );
    const ids = range(1, count);
    const proposals = await mapWithConcurrency(
      ids,
      PROPOSAL_FETCH_CONCURRENCY,
      (proposalId) =>
        this.protocolProposal(networkId, proposalId, {
          includeHistory: false,
          includeVotes: options.includeVotes ?? true,
          voter: options.voter
        }),
    );
    return proposals.filter((proposal): proposal is ProposalDetail => proposal !== null);
  }

  private async protocolProposal(
    networkId: string,
    proposalId: number,
    options: ProposalFetchOptions & { includeHistory?: boolean } = {},
  ): Promise<ProposalDetail | null> {
    const includeHistory = options.includeHistory ?? true;
    const includeVotes = options.includeVotes ?? true;
    const client = this.clientFor(networkId);
    const network = this.networkById(networkId);
    const raw = await client
      .call<unknown>(network.governanceContract, "get_proposal", { proposal_id: proposalId })
      .catch(whenRefused(() => null));
    if (!isRecord(raw)) {
      return null;
    }
    const kind = String(raw.kind ?? "unknown");
    const payload = {
      patch_id: raw.patch_id,
      bundle_hash: raw.bundle_hash,
      activation_height: raw.activation_height,
      uri: raw.uri,
      target_contract: raw.target_contract,
      target_function: raw.target_function,
      kwargs: raw.kwargs,
      protocol: raw.protocol,
      components: raw.components
    };
    const votes = includeVotes ? await this.protocolVoteRecords(networkId, proposalId, options.voter) : [];
    const summary = normalizeProposal({
      networkId,
      layer: "protocol",
      proposalId,
      kind,
      type: kind,
      summary: asString(raw.summary) ?? "",
      proposer: asString(raw.proposer),
      status: normalizeStatus(raw.status),
      createdAt: normalizeDate(raw.created_at),
      expiresAt: normalizeDate(raw.expires_at),
      yesVotes: asNumber(raw.yes_votes),
      noVotes: asNumber(raw.no_votes),
      yesWeight: exactInteger(raw.yes_weight) ?? 0,
      noWeight: exactInteger(raw.no_weight) ?? 0,
      requiredYesVotes: asNumber(raw.required_yes_votes),
      requiredYesWeight: exactInteger(raw.required_yes_weight) ?? 0,
      totalWeightSnapshot: exactInteger(raw.total_weight_snapshot) ?? 0,
      emergency: raw.emergency === true,
      patchId: asString(raw.patch_id),
      activationHeight: exactInteger(raw.activation_height),
      protocol: exactInteger(raw.protocol),
      targetContract: asString(raw.target_contract),
      targetFunction: asString(raw.target_function),
      payload
    });
    const history = includeHistory
      ? await this.proposalHistory(networkId, "protocol", proposalId)
      : { available: false, events: [] };
    const historySummary = proposalHistorySummary(history.events, history.available);
    return {
      ...summary,
      ...historySummary,
      votes: mergeVoteHistory(votes, history.events, "protocol", proposalId),
      timeline: history.events,
      payload,
      uri: asString(raw.uri),
      bundleHash: asString(raw.bundle_hash),
      approvedAt: normalizeDate(raw.approved_at),
      executedAt: normalizeDate(raw.executed_at)
    };
  }

  private async protocolVoters(networkId: string, proposalId: number): Promise<string[]> {
    const client = this.clientFor(networkId);
    const network = this.networkById(networkId);
    const weightSuffixes = await client
      .scanKeySuffixes(
        `${network.governanceContract}.proposal_vote_weights:${proposalId}:`,
      )
      .catch(whenRefused(() => []));
    const currentMembers = await client
      .call<string[]>(network.governanceContract, "get_members", {})
      .catch(whenRefused(() => []));
    return Array.from(new Set([...currentMembers, ...weightSuffixes]));
  }

  private async protocolVoteRecords(
    networkId: string,
    proposalId: number,
    onlyVoter?: string,
  ): Promise<VoteRecord[]> {
    const client = this.clientFor(networkId);
    const network = this.networkById(networkId);
    const voters = onlyVoter ? [onlyVoter] : await this.protocolVoters(networkId, proposalId);
    const records = await Promise.all(
      voters.map(async (voter): Promise<VoteRecord> => {
        const [vote, weight] = await Promise.all([
          client.getState<string | null>(
            network.governanceContract,
            "proposal_votes",
            [String(proposalId), voter],
          ),
          client.getState<number | string | null>(
            network.governanceContract,
            "proposal_vote_weights",
            [String(proposalId), voter],
          )
        ]);
        return {
          proposalId,
          layer: "protocol",
          voter,
          vote: vote === "yes" || vote === "no" ? vote : null,
          weight: exactInteger(weight) ?? 0
        };
      }),
    );
    return records.filter((record) => BigInt(record.weight) > 0n || record.vote !== null);
  }

  private async validatorProposals(
    networkId: string,
    options: ProposalFetchOptions = {},
  ): Promise<ProposalDetail[]> {
    const client = this.clientFor(networkId);
    const network = this.networkById(networkId);
    const count = asNumber(
      await client.getState(network.membershipContract, "total_votes"),
    );
    const ids = range(1, count);
    const proposals = await mapWithConcurrency(
      ids,
      PROPOSAL_FETCH_CONCURRENCY,
      (proposalId) =>
        this.validatorProposal(networkId, proposalId, {
          includeHistory: false,
          includeVotes: options.includeVotes ?? true
        }),
    );
    return proposals.filter((proposal): proposal is ProposalDetail => proposal !== null);
  }

  private async validatorProposal(
    networkId: string,
    proposalId: number,
    options: { includeHistory?: boolean; includeVotes?: boolean } = {},
  ): Promise<ProposalDetail | null> {
    const includeHistory = options.includeHistory ?? true;
    const includeVotes = options.includeVotes ?? true;
    const client = this.clientFor(networkId);
    const network = this.networkById(networkId);
    const raw = await client
      .call<unknown>(network.membershipContract, "get_vote", { proposal_id: proposalId })
      .catch(whenRefused(() => client.abciValue<unknown>(`/validators_vote/${proposalId}`)))
      .catch(whenRefused(() => null));
    if (!isRecord(raw)) {
      return null;
    }
    const type = String(raw.type ?? "unknown");
    const votesRaw = includeVotes
      ? await client
        .call<unknown[]>(network.membershipContract, "get_vote_records", {
          proposal_id: proposalId
        })
        .catch(whenRefused(() => client.abciValue<unknown[]>(`/validators_vote_records/${proposalId}`)))
        .catch(whenRefused(() => []))
      : [];
    const votes = Array.isArray(votesRaw)
      ? votesRaw.map((record) => normalizeVoteRecord(record, "validator", proposalId))
      : [];
    const summary = normalizeProposal({
      networkId,
      layer: "validator",
      proposalId,
      kind: "validator_vote",
      type,
      // `validators` proposals carry no on-chain summary; leave it empty so
      // `titleFromPayload` derives a descriptive title from type + arg.
      summary: "",
      proposer: asString(raw.proposer),
      status: normalizeStatus(raw.status),
      createdAt: normalizeDate(raw.created_at),
      expiresAt: normalizeDate(raw.expiry),
      yesVotes: asNumber(raw.yes),
      noVotes: asNumber(raw.no),
      yesWeight: exactInteger(raw.yes_weight) ?? 0,
      noWeight: exactInteger(raw.no_weight) ?? 0,
      requiredYesVotes: asNumber(raw.required_yes_votes),
      requiredYesWeight: exactInteger(raw.required_yes_weight) ?? 0,
      totalWeightSnapshot: exactInteger(raw.total_weight_snapshot) ?? 0,
      arg: raw.arg,
      payload: raw
    });
    const [payout, history] = await Promise.all([
      readPayout(client, summary),
      includeHistory
        ? this.proposalHistory(networkId, "validator", proposalId, type)
        : { available: false, events: [] }
    ]);
    const historySummary = proposalHistorySummary(history.events, history.available);
    return {
      ...summary,
      ...historySummary,
      payout,
      votes: mergeVoteHistory(votes, history.events, "validator", proposalId),
      timeline: history.events,
      payload: raw,
      result: raw.result
    };
  }

  private async enrichSummariesWithRecentHistory(
    networkId: string,
    proposals: ProposalSummary[],
  ): Promise<ProposalSummary[]> {
    const history = await this.recentGovernanceHistory(networkId);
    if (!history.available || history.events.length === 0) {
      return proposals;
    }
    const byProposal = new Map<string, GovernanceHistoryEvent[]>();
    for (const event of history.events) {
      if (event.proposalId == null || event.layer === "unknown") {
        continue;
      }
      const key = `${event.layer}-${event.proposalId}`;
      const current = byProposal.get(key) ?? [];
      current.push(event);
      byProposal.set(key, current);
    }
    return proposals.map((proposal) => {
      const events = byProposal.get(`${proposal.layer}-${proposal.proposalId}`) ?? [];
      return events.length
        ? { ...proposal, ...proposalHistorySummary(events, true) }
        : proposal;
    });
  }

  private async recentGovernanceHistory(
    networkId: string,
  ): Promise<GovernanceHistoryResponse> {
    const client = this.clientFor(networkId);
    const network = this.networkById(networkId);
    try {
      const recent = await client.recentEvents({ limit: 100 });
      this.bdsAvailable.set(networkId, recent.available);
      if (!recent.available) {
        return { available: false, events: [] };
      }
      const events = recent.items
        .filter((event) =>
          event.contract === network.governanceContract ||
          event.contract === network.membershipContract ||
          event.contract === TREASURY
        )
        .map((event) =>
          normalizeHistoryEvent(
            event,
            event.contract === network.governanceContract ? "protocol" : "validator",
          )
        )
        .sort(compareHistoryEventsDesc)
        .slice(0, 30);
      return { available: true, events };
    } catch {
      this.bdsAvailable.set(networkId, false);
      return { available: false, events: [] };
    }
  }

  private async proposalHistory(
    networkId: string,
    layer: GovernanceLayer,
    proposalId: number,
    type?: string,
  ): Promise<{ available: boolean; events: GovernanceHistoryEvent[] }> {
    // Skip the per-event query matrix when this node has already proven it
    // has no BDS event endpoints.
    if (this.bdsAvailable.get(networkId) === false) {
      return { available: false, events: [] };
    }
    const client = this.clientFor(networkId);
    const network = this.networkById(networkId);
    const contract =
      layer === "protocol"
        ? network.governanceContract
        : network.membershipContract;
    const eventNames: [contract: string, event: string][] =
      (layer === "protocol" ? PROTOCOL_EVENTS : VALIDATOR_EVENTS).map((event) => [contract, event]);
    if (type === "dao_payout") eventNames.push([TREASURY, PAYOUT_EVENT]);
    let available = false;
    const events: GovernanceHistoryEvent[] = [];
    for (const [emitter, eventName] of eventNames) {
      try {
        const rawEvents = await client.listEvents(emitter, eventName, { limit: 200 });
        available = true;
        for (const rawEvent of rawEvents) {
          const event = normalizeHistoryEvent(rawEvent, layer);
          if (event.proposalId === proposalId) {
            events.push(event);
          }
        }
      } catch {
        // Direct RPC mode still works without BDS; history stays unavailable.
      }
    }
    if (available) {
      this.bdsAvailable.set(networkId, true);
    }
    return {
      available,
      events: events.sort(compareHistoryEventsAsc)
    };
  }

  private clientFor(networkId: string): XianReadClient {
    const client = this.clients.get(networkId);
    if (!client) {
      throw new Error(`unknown network ${networkId}`);
    }
    return client;
  }

  private networkById(networkId: string): NetworkConfig {
    const network = this.networks.find((candidate) => candidate.id === networkId);
    if (!network) {
      throw new Error(`unknown network ${networkId}`);
    }
    return network;
  }
}

function normalizeHistoryEvent(
  event: XianIndexedEvent,
  layer: GovernanceLayer,
): GovernanceHistoryEvent {
  const data = {
    ...(event.dataIndexed ?? {}),
    ...(event.data ?? {})
  };
  const eventName = event.event ?? "UnknownEvent";
  return {
    id: event.id,
    layer,
    proposalId: maybeNumber(data.proposal_id),
    contract: event.contract,
    event: eventName,
    title: historyEventTitle(eventName, data),
    txHash: event.txHash,
    blockHeight: maybeNumber(event.blockHeight),
    createdAt: event.createdAt,
    actor: eventActor(data, event),
    data
  };
}

function historyEventTitle(
  eventName: string,
  data: Record<string, unknown>,
): string {
  const proposalId = maybeNumber(data.proposal_id);
  const suffix = proposalId == null ? "" : ` #${proposalId}`;
  // "ValidatorProposalApproved" reads "Approved", "StatePatchScheduled" reads "State patch scheduled".
  const change = eventName.replace(/^(Validator)?Proposal/, "");
  if (change === "Voted") return `Vote cast${suffix}`;
  if (eventName === PAYOUT_EVENT) return (PAYOUT_EVENT_TITLES[String(data.status)] ?? "Treasury payout") + suffix;
  return change.replace(/\B[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`) + suffix;
}

function eventActor(
  data: Record<string, unknown>,
  event: XianIndexedEvent,
): string | null {
  return (
    asString(data.voter) ??
    asString(data.proposer) ??
    asString(data.approver) ??
    asString(data.rejector) ??
    asString(data.expirer) ??
    asString(data.executor) ??
    event.signer ??
    event.caller ??
    null
  );
}

function proposalHistorySummary(
  events: GovernanceHistoryEvent[],
  available: boolean,
): Pick<
  ProposalSummary,
  "historyAvailable" | "lastEventAt" | "lastTxHash" | "lastBlockHeight" | "eventCount"
> {
  const latest = [...events].sort(compareHistoryEventsDesc)[0];
  return {
    historyAvailable: available,
    lastEventAt: latest?.createdAt ?? null,
    lastTxHash: latest?.txHash ?? null,
    lastBlockHeight: latest?.blockHeight ?? null,
    eventCount: events.length
  };
}

function mergeVoteHistory(
  votes: VoteRecord[],
  events: GovernanceHistoryEvent[],
  layer: GovernanceLayer,
  proposalId: number,
): VoteRecord[] {
  const byVoter = new Map(votes.map((vote) => [vote.voter, { ...vote }]));
  const voteEventName = layer === "protocol" ? "ProposalVoted" : "ValidatorProposalVoted";
  for (const event of events) {
    if (event.event !== voteEventName || event.proposalId !== proposalId) {
      continue;
    }
    const voter = asString(event.data.voter) ?? event.actor;
    if (!voter) {
      continue;
    }
    const existing =
      byVoter.get(voter) ??
      ({
        proposalId,
        layer,
        voter,
        vote: null,
        weight: 0
      } satisfies VoteRecord);
    const vote = event.data.vote === "yes" || event.data.vote === "no"
      ? event.data.vote
      : existing.vote;
    byVoter.set(voter, {
      ...existing,
      vote,
      weight: existing.weight || (exactInteger(event.data.weight) ?? 0),
      txHash: existing.txHash ?? event.txHash ?? null,
      blockHeight: existing.blockHeight ?? event.blockHeight ?? null,
      votedAt: existing.votedAt ?? event.createdAt ?? null
    });
  }
  return [...byVoter.values()].sort((left, right) => {
    const difference = BigInt(right.weight) - BigInt(left.weight);
    if (difference !== 0n) return difference > 0n ? 1 : -1;
    return left.voter.localeCompare(right.voter);
  });
}

function compareHistoryEventsAsc(
  left: GovernanceHistoryEvent,
  right: GovernanceHistoryEvent,
): number {
  const leftHeight = left.blockHeight ?? Number.MAX_SAFE_INTEGER;
  const rightHeight = right.blockHeight ?? Number.MAX_SAFE_INTEGER;
  if (leftHeight !== rightHeight) {
    return leftHeight - rightHeight;
  }
  const leftId = left.id ?? Number.MAX_SAFE_INTEGER;
  const rightId = right.id ?? Number.MAX_SAFE_INTEGER;
  if (leftId !== rightId) {
    return leftId - rightId;
  }
  return compareTimestamps(left.createdAt, right.createdAt);
}

function compareHistoryEventsDesc(
  left: GovernanceHistoryEvent,
  right: GovernanceHistoryEvent,
): number {
  return -compareHistoryEventsAsc(left, right);
}

function compareTimestamps(left?: string | null, right?: string | null): number {
  return Number((timestampMicros(left) ?? 0n) - (timestampMicros(right) ?? 0n));
}

function normalizeProposal(input: {
  networkId: string;
  layer: GovernanceLayer;
  proposalId: number;
  kind: string;
  type: string;
  summary: string;
  proposer?: string | null;
  status: ProposalStatus;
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
  protocol?: number | string | null;
  targetContract?: string | null;
  targetFunction?: string | null;
  arg?: unknown;
  payload: unknown;
}): ProposalSummary {
  return {
    networkId: input.networkId,
    layer: input.layer,
    proposalId: input.proposalId,
    kind: input.kind,
    type: input.type,
    title:
      input.summary ||
      titleFromPayload(input.kind, input.type, input.arg ?? input.payload),
    summary: input.summary,
    status: input.status,
    proposer: input.proposer ?? null,
    createdAt: input.createdAt ?? null,
    expiresAt: input.expiresAt ?? null,
    yesVotes: input.yesVotes,
    noVotes: input.noVotes,
    yesWeight: input.yesWeight,
    noWeight: input.noWeight,
    requiredYesVotes: input.requiredYesVotes,
    requiredYesWeight: input.requiredYesWeight,
    totalWeightSnapshot: input.totalWeightSnapshot,
    emergency: input.emergency,
    patchId: input.patchId,
    activationHeight: input.activationHeight,
    protocol: input.protocol,
    targetContract: input.targetContract,
    targetFunction: input.targetFunction,
    arg: input.arg
  };
}

export function normalizeValidator(
  value: unknown,
  defaultActive: boolean,
): ValidatorRecord {
  const record = isRecord(value) ? value : {};
  return {
    account: String(record.account ?? "unknown"),
    moniker: asString(record.moniker),
    status: asString(record.status),
    active: typeof record.active === "boolean" ? record.active : defaultActive,
    jailed: record.jailed === true,
    jailReason: asString(record.jail_reason),
    lastJailedAt: normalizeDate(record.last_jailed_at),
    lastUnjailedAt: normalizeDate(record.last_unjailed_at),
    totalSlashed: amountValue(record.total_slashed),
    lastSlashedAt: normalizeDate(record.last_slashed_at),
    lastEvidenceId: asString(record.last_evidence_id),
    lastEvidenceType: asString(record.last_evidence_type),
    lastEvidenceHeight: exactInteger(record.last_evidence_height),
    lastEvidenceAt: normalizeDate(record.last_evidence_at),
    power: exactInteger(record.power) ?? 0,
    requestedPower: exactInteger(record.requested_power),
    rewardKey: asString(record.reward_key),
    networkEndpoint: asString(record.network_endpoint),
    metadataUri: asString(record.metadata_uri),
    lockedBonus: amountValue(record.locked_bonus),
    lockedBonusUntil: normalizeDate(record.locked_bonus_until),
    selfBond: amountValue(record.self_bond),
    totalDelegated: amountValue(record.total_delegated),
    totalBond: amountValue(record.total_bond),
    commissionBps: maybeNumber(record.commission_bps),
    delegatorCount: exactInteger(record.delegator_count),
    pendingUnbondCount: exactInteger(record.pending_unbond_count),
    pendingUnbondTotal:
      amountValue(record.pending_unbond_total),
    nextUnbondUnlockAt: normalizeDate(record.next_unbond_unlock_at),
    pendingRegistration: record.pending_registration === true,
    pendingLeaveAt: normalizeDate(record.pending_leave_at),
    lastRebalanceEpoch: exactInteger(record.last_rebalance_epoch),
    eligibleAtEpoch: exactInteger(record.eligible_at_epoch),
    selectionEligibleAtLastRebalance:
      record.selection_eligible_at_last_rebalance === true,
    registeredAt: normalizeDate(record.registered_at),
    joinedAt: normalizeDate(record.joined_at),
    leftAt: normalizeDate(record.left_at)
  };
}

function normalizeVoteRecord(
  value: unknown,
  layer: GovernanceLayer,
  proposalId: number,
): VoteRecord {
  const record = isRecord(value) ? value : {};
  const vote = record.vote === "yes" || record.vote === "no" ? record.vote : null;
  return {
    proposalId,
    layer,
    voter: String(record.voter ?? "unknown"),
    vote,
    weight: exactInteger(record.weight) ?? 0
  };
}

function normalizePatch(value: unknown): StatePatchRecord | null {
  if (!isRecord(value)) {
    return null;
  }
  return {
    patchId: String(value.patch_id ?? ""),
    proposalId: asNumber(value.proposal_id),
    status: String(value.status ?? "unknown"),
    summary: asString(value.summary),
    uri: asString(value.uri),
    bundleHash: asString(value.bundle_hash),
    activationHeight: exactInteger(value.activation_height),
    emergency: value.emergency === true,
    createdAt: normalizeDate(value.created_at),
    approvedAt: normalizeDate(value.approved_at),
    appliedAtNanos: exactInteger(value.applied_at_nanos),
    appliedBlockHeight: exactInteger(value.applied_block_height),
    appliedBlockHash: asString(value.applied_block_hash),
    executionHash: asString(value.execution_hash)
  };
}

/** Inclusive integer range `[start, end]`; empty when `end < start`. */
function range(start: number, end: number): number[] {
  if (!Number.isFinite(end) || end < start) {
    return [];
  }
  const out: number[] = [];
  for (let value = start; value <= end; value += 1) {
    out.push(value);
  }
  return out;
}

/** Map with a bounded number of in-flight async tasks, preserving order. */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));
  const workers = Array.from({ length: workerCount }, async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) {
        return;
      }
      results[index] = await mapper(items[index]!, index);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Compute a connected account's relationship to a proposal from its
 * snapshotted vote matrix. Mirrors the chain's eligibility rules: an account
 * can still vote only when the proposal is pending and unexpired, a state
 * patch's activation height is still ahead, it holds snapshot weight, and it
 * has not already voted.
 */
function computeViewer(
  proposal: ProposalSummary,
  votes: VoteRecord[],
  account?: string | null,
  latestHeight: number | string | null = null,
): ProposalViewerState | null {
  if (!account) {
    return null;
  }
  const record = votes.find((vote) => vote.voter === account) ?? null;
  const weight = record?.weight ?? 0;
  const vote = record?.vote ?? null;
  return {
    account,
    eligible: votingOpen(proposal, latestHeight) && BigInt(weight) > 0n && vote === null,
    hasVoted: vote !== null,
    vote,
    weight,
    isProposer: proposal.proposer === account
  };
}

/** The chain accepts votes only on a pending, unexpired proposal before patch activation. */
function votingOpen(proposal: ProposalSummary, latestHeight: number | string | null): boolean {
  return (
    proposal.status === "pending" &&
    !isPastExpiry(proposal.expiresAt) &&
    !patchActivationReached(proposal, latestHeight)
  );
}

/**
 * The chain rejects votes on a state patch once the executing block would be
 * past its activation height, i.e. from `latestHeight >= activationHeight`.
 */
function patchActivationReached(
  proposal: ProposalSummary,
  latestHeight: number | string | null,
): boolean {
  if (proposal.kind !== "state_patch" || proposal.activationHeight == null || latestHeight == null) {
    return false;
  }
  return BigInt(latestHeight) >= BigInt(proposal.activationHeight);
}

/**
 * Reduce a fully-loaded proposal detail to the list summary, attaching
 * per-viewer eligibility and dropping heavy detail-only fields (votes,
 * timeline, payload) from the list payload.
 */
function toSummary(
  detail: ProposalDetail,
  account?: string | null,
  latestHeight: number | string | null = null,
): ProposalSummary {
  const {
    votes,
    payload: _payload,
    timeline: _timeline,
    uri: _uri,
    bundleHash: _bundleHash,
    approvedAt: _approvedAt,
    executedAt: _executedAt,
    result: _result,
    ...summary
  } = detail;
  return { ...summary, viewer: computeViewer(summary, votes, account, latestHeight) };
}

function normalizeStatus(value: unknown): ProposalStatus {
  return PROPOSAL_STATUSES.find((status) => status === value) ?? "unknown";
}

function maybeNumber(value: unknown): number | null {
  const parsed = asNumber(value, Number.NaN);
  return Number.isFinite(parsed) ? parsed : null;
}

function stringValues(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const values: string[] = [];
  for (const item of value) {
    if (typeof item === "string") {
      values.push(item);
    }
  }
  return values;
}

