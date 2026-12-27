import { afterEach, describe, expect, it, vi } from "vitest";

import { XianReadClient } from "../src/server/rpc";
import { GovernanceService, normalizeValidator } from "../src/server/governanceService";

describe("validator read model", () => {
  it("normalizes lifecycle, slash, evidence, selection, and unbond fields", () => {
    const validator = normalizeValidator(
      {
        account: "node1",
        status: "leaving",
        active: true,
        jailed: true,
        jail_reason: "duplicate_vote",
        last_jailed_at: { __time__: [2026, 1, 2, 3, 4, 5] },
        total_slashed: "125.5",
        last_slashed_at: "2026-01-02T03:04:05Z",
        last_evidence_id: "evidence-1",
        last_evidence_type: "DUPLICATE_VOTE",
        last_evidence_height: 42,
        pending_unbond_count: 2,
        pending_unbond_total: "500",
        next_unbond_unlock_at: { __time__: [2026, 1, 9, 3, 4, 5] },
        pending_leave_at: { __time__: [2026, 1, 8, 3, 4, 5] },
        last_rebalance_epoch: 12,
        eligible_at_epoch: 13,
        selection_eligible_at_last_rebalance: false,
        registered_at: { __time__: [2025, 12, 1, 0, 0, 0] },
        power: 10
      },
      false,
    );

    expect(validator).toMatchObject({
      account: "node1",
      status: "leaving",
      active: true,
      jailed: true,
      jailReason: "duplicate_vote",
      lastJailedAt: "2026-01-02T03:04:05Z",
      totalSlashed: "125.5",
      lastEvidenceId: "evidence-1",
      lastEvidenceType: "DUPLICATE_VOTE",
      lastEvidenceHeight: 42,
      pendingUnbondCount: 2,
      pendingUnbondTotal: "500",
      nextUnbondUnlockAt: "2026-01-09T03:04:05Z",
      pendingLeaveAt: "2026-01-08T03:04:05Z",
      lastRebalanceEpoch: 12,
      eligibleAtEpoch: 13,
      selectionEligibleAtLastRebalance: false,
      registeredAt: "2025-12-01T00:00:00Z"
    });
  });
});

it.each([
  { microsecond: 0, fraction: "" },
  { microsecond: 1, fraction: ".000001" },
  { microsecond: 123456, fraction: ".123456" },
  { microsecond: 999999, fraction: ".999999" }
])("preserves exact microsecond unbond times ($microsecond)", ({ microsecond, fraction }) => {
  expect(normalizeValidator({
    account: "validator", pending_unbond_count: 1,
    next_unbond_unlock_at: { __time__: [2026, 1, 9, 3, 4, 5, microsecond] }
  }, false).nextUnbondUnlockAt).toBe(`2026-01-09T03:04:05${fraction}Z`);
});

it("preserves an unanchored pending unlock instead of making up a date", () => {
  expect(normalizeValidator({
    account: "validator", pending_unbond_count: 2, next_unbond_unlock_at: null
  }, false)).toMatchObject({ pendingUnbondCount: 2, nextUnbondUnlockAt: null });
});

it("keeps exact validator powers, bonds and slashed amounts through the API model", () => {
  const units = 9007199254740993n;
  const fraction = "0.000000000000000000000000000001";
  const record = normalizeValidator({
    account: "validator", power: units, self_bond: units, locked_bonus: fraction,
    locked_bonus_until: { __time__: [2027, 11, 15, 0, 0, 0] },
    pending_unbond_total: units + 1n, total_slashed: fraction
  }, true);
  expect(JSON.parse(JSON.stringify(record))).toMatchObject({
    power: String(units), selfBond: String(units), lockedBonus: fraction,
    lockedBonusUntil: "2027-11-15T00:00:00Z",
    pendingUnbondTotal: String(units + 1n), totalSlashed: fraction
  });
});


afterEach(() => { vi.restoreAllMocks(); });

it("returns the full consensus timestamp and sums validator weights as integers", async () => {
  const network = { id: "local", name: "Local", rpcUrl: "http://localhost",
    governanceContract: "governance", membershipContract: "validators" };
  const service = new GovernanceService([network]);
  const nanos = 1787956394123456789n;
  vi.spyOn(XianReadClient.prototype, "getState").mockImplementation(async (_contract, name) =>
    name === "proposal_count" ? 1 : 0);
  vi.spyOn(XianReadClient.prototype, "getChainStatus").mockResolvedValue({
    chainId: "local", latestHeight: 1, latestBlockTime: null, catchingUp: false, nodeMoniker: "local"
  });
  vi.spyOn(XianReadClient.prototype, "call").mockImplementation(async (_contract, method) => {
    if (method === "get_proposal") return { kind: "state_patch", patch_id: "patch-1" };
    if (method === "get_patch") return { patch_id: "patch-1", applied_at_nanos: nanos };
    if (method === "get_validator_count") return 0;
    if (method === "get_active_validators") return [
      { account: "one", power: 9007199254740992n }, { account: "two", power: 1 }
    ];
    return [];
  });
  expect((await service.statePatches("local")).patches[0].appliedAtNanos).toBe(String(nanos));
  expect((await service.overview("local")).totalVotingWeight).toBe("9007199254740993");
});

it("does not mark an expired pending proposal as needing the viewer's vote", async () => {
  const network = { id: "local", name: "Local", rpcUrl: "http://localhost",
    governanceContract: "governance", membershipContract: "validators" };
  const service = new GovernanceService([network]);
  const past = new Date(Date.now() - 60_000);
  const time = (d: Date) => ({ __time__: [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(),
    d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()] });
  vi.spyOn(XianReadClient.prototype, "scanKeySuffixes").mockResolvedValue(["me"]);
  vi.spyOn(XianReadClient.prototype, "listEvents").mockRejectedValue(new Error("no bds"));
  vi.spyOn(XianReadClient.prototype, "getState").mockImplementation(async (_contract, name) =>
    name === "proposal_vote_weights" ? 5 : null);
  vi.spyOn(XianReadClient.prototype, "call").mockImplementation(async (_contract, method) => {
    if (method === "get_proposal") return { kind: "contract_call", status: "pending",
      expires_at: time(past), created_at: time(past) };
    return [];
  });
  const proposal = await service.proposal("local", "protocol", 1, "me");
  expect(proposal?.status).toBe("pending");
  expect(proposal?.viewer).toMatchObject({ eligible: false, hasVoted: false, weight: 5 });
});

it("closes voting on a state patch once its activation height is reached", async () => {
  const network = { id: "local", name: "Local", rpcUrl: "http://localhost",
    governanceContract: "governance", membershipContract: "validators" };
  const future = new Date(Date.now() + 86_400_000);
  const time = (d: Date) => ({ __time__: [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(),
    d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()] });
  vi.spyOn(XianReadClient.prototype, "scanKeySuffixes").mockResolvedValue(["me"]);
  vi.spyOn(XianReadClient.prototype, "listEvents").mockRejectedValue(new Error("no bds"));
  vi.spyOn(XianReadClient.prototype, "recentEvents").mockRejectedValue(new Error("no bds"));
  vi.spyOn(XianReadClient.prototype, "getState").mockImplementation(async (_contract, name) =>
    name === "proposal_vote_weights" ? 5 : name === "proposal_count" ? 1 : null);
  vi.spyOn(XianReadClient.prototype, "call").mockImplementation(async (_contract, method) => {
    if (method === "get_proposal") return { kind: "state_patch", status: "pending", patch_id: "p1",
      activation_height: 10, expires_at: time(future) };
    return [];
  });
  const status = vi.spyOn(XianReadClient.prototype, "getChainStatus");
  for (const [height, eligible] of [[9, true], [10, false], [11, false]] as const) {
    status.mockResolvedValue({ chainId: "local", latestHeight: height, latestBlockTime: null, catchingUp: false, nodeMoniker: null });
    const service = new GovernanceService([network]);
    expect((await service.proposal("local", "protocol", 1, "me"))?.viewer?.eligible).toBe(eligible);
    expect((await service.proposals("local", "me")).proposals[0]?.viewer?.eligible).toBe(eligible);
  }
});

it("lists proposals newest first and breaks creation-time ties by proposal id", async () => {
  const network = { id: "local", name: "Local", rpcUrl: "http://localhost",
    governanceContract: "governance", membershipContract: "validators" };
  const created: Record<number, number> = { 1: 1, 2: 2, 3: 1 };
  vi.spyOn(XianReadClient.prototype, "scanKeySuffixes").mockResolvedValue([]);
  vi.spyOn(XianReadClient.prototype, "listEvents").mockRejectedValue(new Error("no bds"));
  vi.spyOn(XianReadClient.prototype, "recentEvents").mockRejectedValue(new Error("no bds"));
  vi.spyOn(XianReadClient.prototype, "getState").mockImplementation(async (_contract, name) =>
    name === "proposal_count" ? 3 : null);
  vi.spyOn(XianReadClient.prototype, "call").mockImplementation(async (_contract, method, kwargs) => {
    const id = Number((kwargs as { proposal_id?: number }).proposal_id);
    if (method === "get_proposal") {
      return { kind: "contract_call", status: "approved", created_at: { __time__: [2026, 1, 1, 0, 0, 0, created[id]] } };
    }
    return [];
  });
  const service = new GovernanceService([network]);
  const { proposals } = await service.proposals("local", null);
  expect(proposals.map((proposal) => proposal.proposalId)).toEqual([2, 3, 1]);
  expect(proposals.every((proposal) => proposal.viewer === null)).toBe(true);
});

it("reads only the viewer's own vote for each listed proposal", async () => {
  const network = { id: "local", name: "Local", rpcUrl: "http://localhost",
    governanceContract: "governance", membershipContract: "validators" };
  const members = Array.from({ length: 50 }, (_, index) => `member-${index}`);
  vi.spyOn(XianReadClient.prototype, "getChainStatus").mockResolvedValue(
    { chainId: "local", latestHeight: 1, latestBlockTime: null, catchingUp: false, nodeMoniker: null });
  vi.spyOn(XianReadClient.prototype, "recentEvents").mockRejectedValue(new Error("no bds"));
  vi.spyOn(XianReadClient.prototype, "scanKeySuffixes").mockResolvedValue(members);
  const getState = vi.spyOn(XianReadClient.prototype, "getState").mockImplementation(async (_contract, name, keys) =>
    name === "proposal_count" ? 4 : keys?.[1] !== "member-7" ? null
      : name === "proposal_votes" ? "no" : name === "proposal_vote_weights" ? 5 : null);
  vi.spyOn(XianReadClient.prototype, "call").mockImplementation(async (_contract, method) =>
    method === "get_proposal" ? { kind: "contract_call", status: "pending" } : members);
  const service = new GovernanceService([network]);

  const { proposals } = await service.proposals("local", "member-7");
  const outsider = await service.proposals("local", "stranger");

  expect(proposals.map((proposal) => proposal.viewer)).toEqual(
    Array(4).fill({ account: "member-7", eligible: false, hasVoted: true, vote: "no", weight: 5, isProposer: false }));
  expect(outsider.proposals[0]?.viewer).toMatchObject({ eligible: false, hasVoted: false, weight: 0 });
  expect(getState.mock.calls.length).toBeLessThan(25);
});

it("has no viewer state for a proposal read without an account", async () => {
  const network = { id: "local", name: "Local", rpcUrl: "http://localhost",
    governanceContract: "governance", membershipContract: "validators" };
  vi.spyOn(XianReadClient.prototype, "listEvents").mockRejectedValue(new Error("no bds"));
  vi.spyOn(XianReadClient.prototype, "scanKeySuffixes").mockResolvedValue([]);
  vi.spyOn(XianReadClient.prototype, "getState").mockResolvedValue(null);
  vi.spyOn(XianReadClient.prototype, "call").mockImplementation(async (_contract, method) =>
    method === "get_proposal" ? { kind: "contract_call", status: "pending" } : []);
  const status = vi.spyOn(XianReadClient.prototype, "getChainStatus");
  const service = new GovernanceService([network]);
  const proposal = await service.proposal("local", "protocol", 1, null);
  expect(proposal?.status).toBe("pending");
  expect(proposal?.viewer).toBeNull();
  expect(status).not.toHaveBeenCalled();
});

it("keeps an open non-patch proposal votable at any chain height", async () => {
  const network = { id: "local", name: "Local", rpcUrl: "http://localhost",
    governanceContract: "governance", membershipContract: "validators" };
  vi.spyOn(XianReadClient.prototype, "scanKeySuffixes").mockResolvedValue(["me"]);
  vi.spyOn(XianReadClient.prototype, "listEvents").mockRejectedValue(new Error("no bds"));
  vi.spyOn(XianReadClient.prototype, "getState").mockImplementation(async (_contract, name) =>
    name === "proposal_vote_weights" ? 5 : null);
  vi.spyOn(XianReadClient.prototype, "call").mockImplementation(async (_contract, method) =>
    method === "get_proposal" ? { kind: "contract_call", status: "pending", activation_height: 10 } : []);
  vi.spyOn(XianReadClient.prototype, "getChainStatus").mockResolvedValue(
    { chainId: "local", latestHeight: 50, latestBlockTime: null, catchingUp: false, nodeMoniker: null });
  const service = new GovernanceService([network]);
  const proposal = await service.proposal("local", "protocol", 1, "me");
  expect(proposal?.viewer).toMatchObject({ eligible: true, weight: 5 });
});

it.each(["scheduled", "refused", "cancelled", "applied", "made-up"])(
  "reports a protocol upgrade with node status %s",
  async (status) => {
    const network = { id: "local", name: "Local", rpcUrl: "http://localhost",
      governanceContract: "governance", membershipContract: "validators" };
    const components = { gas_schedule: "xvm-gas-2" };
    vi.spyOn(XianReadClient.prototype, "scanKeySuffixes").mockResolvedValue([]);
    vi.spyOn(XianReadClient.prototype, "listEvents").mockRejectedValue(new Error("no bds"));
    vi.spyOn(XianReadClient.prototype, "call").mockImplementation(async (_contract, method) =>
      method === "get_proposal"
        ? { kind: "protocol_upgrade", status, protocol: 2, components, activation_height: 1300 }
        : []);
    const proposal = await new GovernanceService([network]).proposal("local", "protocol", 1);
    expect(proposal).toMatchObject({
      status: status === "made-up" ? "unknown" : status,
      title: "Upgrade to protocol 2",
      protocol: 2,
      activationHeight: 1300,
      payload: { protocol: 2, components }
    });
  },
);

it.each([
  ["protocol", "ProposalSubmitted", "Submitted #7"],
  ["protocol", "ProposalVoted", "Vote cast #7"],
  ["protocol", "ProposalApproved", "Approved #7"],
  ["protocol", "ProposalExecuted", "Executed #7"],
  ["protocol", "StatePatchScheduled", "State patch scheduled #7"],
  ["protocol", "ProtocolChangeApproved", "Protocol change approved #7"],
  ["validator", "ValidatorProposalSubmitted", "Submitted #7"],
  ["validator", "ValidatorProposalVoted", "Vote cast #7"],
  ["validator", "ValidatorProposalApproved", "Approved #7"],
  ["validator", "ValidatorProposalRejected", "Rejected #7"],
  ["validator", "ValidatorProposalExpired", "Expired #7"]
] as const)("words the %s event %s in the proposal's timeline", async (layer, name, title) => {
  const network = { id: "local", name: "Local", rpcUrl: "http://localhost",
    governanceContract: "governance", membershipContract: "validators" };
  vi.spyOn(XianReadClient.prototype, "scanKeySuffixes").mockResolvedValue([]);
  vi.spyOn(XianReadClient.prototype, "call").mockImplementation(async (_contract, method) =>
    method === "get_proposal" ? { kind: "protocol_cancel", status: "applied", protocol: 2 }
      : method === "get_vote" ? { type: "topic_vote", status: "approved" } : []);
  vi.spyOn(XianReadClient.prototype, "listEvents").mockImplementation(async (_contract, event) =>
    event === name
      ? [{ contract: "governance", event, data: { proposal_id: 7 } }] as never
      : []);
  const proposal = await new GovernanceService([network]).proposal("local", layer, 7);
  expect(proposal?.timeline?.map((event) => event.title)).toEqual([title]);
});

it("names the validator that opened a validator proposal", async () => {
  const network = { id: "local", name: "Local", rpcUrl: "http://localhost",
    governanceContract: "governance", membershipContract: "validators" };
  vi.spyOn(XianReadClient.prototype, "listEvents").mockResolvedValue([]);
  vi.spyOn(XianReadClient.prototype, "call").mockImplementation(async (_contract, method) =>
    method === "get_vote" ? { type: "topic_vote", status: "pending", proposer: "node-1" } : []);
  const proposal = await new GovernanceService([network]).proposal("local", "validator", 7);
  expect(proposal?.proposer).toBe("node-1");
});

it("reads the patch and upgrade delays from the governance contract", async () => {
  const service = new GovernanceService([{ id: "local", name: "Local", rpcUrl: "http://localhost",
    governanceContract: "governance", membershipContract: "validators" }]);
  const delays: Record<string, number> = { min_patch_delay_blocks: 20, emergency_patch_delay_blocks: 5,
    min_upgrade_delay_blocks: 1209600, emergency_upgrade_delay_blocks: 86400 };
  vi.spyOn(XianReadClient.prototype, "getState").mockImplementation(async (contract, name, keys) =>
    contract === "governance" && name === "metadata" ? delays[String(keys?.[0])] ?? null : null);
  expect(await service.governanceParameters("local")).toMatchObject({
    minPatchDelayBlocks: 20, emergencyPatchDelayBlocks: 5,
    minUpgradeDelayBlocks: 1209600, emergencyUpgradeDelayBlocks: 86400
  });
});

describe("reads that the node could not answer", () => {
  const network = { id: "local", name: "Local", rpcUrl: "http://localhost",
    governanceContract: "governance", membershipContract: "validators" };
  const busy = new Error("Simulation capacity exceeded on this node; retry later");
  const refuse = (method: string, error: Error) => {
    vi.spyOn(XianReadClient.prototype, "getState").mockImplementation(async (_contract, name) =>
      name === "proposal_count" || name === "total_votes" ? 1 : null);
    vi.spyOn(XianReadClient.prototype, "scanKeySuffixes").mockResolvedValue([]);
    vi.spyOn(XianReadClient.prototype, "recentEvents").mockRejectedValue(new Error("no bds"));
    vi.spyOn(XianReadClient.prototype, "listEvents").mockRejectedValue(new Error("no bds"));
    vi.spyOn(XianReadClient.prototype, "abciValue").mockRejectedValue(error);
    vi.spyOn(XianReadClient.prototype, "call").mockImplementation(async (_contract, name) => {
      if (name === method) throw error;
      if (name === "get_proposal") return { kind: "contract_call", status: "pending" };
      return name === "get_vote" ? { type: "topic_vote", status: "pending" } : [];
    });
    return new GovernanceService([network]);
  };

  it.each(["get_proposal", "get_vote", "get_vote_records"])(
    "fails the list instead of leaving out what a busy node refused (%s)", async (method) => {
      await expect(refuse(method, busy).proposals("local", "me")).rejects.toThrow(busy);
    });

  it.each(["get_policy_config", "get_recovery_vote_types"])(
    "fails the rules instead of showing them empty (%s)", async (method) => {
      await expect(refuse(method, busy).policy("local")).rejects.toThrow(busy);
    });

  it.each(["get_proposal", "get_vote"])("keeps the other proposals when the contract refuses one (%s)", async (method) => {
    const { proposals } = await refuse(method, new Error("No such proposal.")).proposals("local", "me");
    expect(proposals).toHaveLength(1);
  });
});
