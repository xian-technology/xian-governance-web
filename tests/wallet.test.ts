import { describe, expect, it, vi } from "vitest";
import { InjectedXianWallet } from "@xian-tech/provider";
import { OUT_OF_CHI_MESSAGE } from "@xian-tech/web-kit";

import {
  canExpire,
  ChainMismatchError,
  canVote,
  resolveGovernanceContracts,
  resolveSigningChainId,
  sendGovernanceCall,
  submitExpire,
  voteCallFor
} from "../src/client/wallet";
import type { ProposalDetail } from "../src/shared/types";

const contracts = {
  governanceContract: "custom_governance",
  membershipContract: "custom_members"
};

const baseProposal: ProposalDetail = {
  networkId: "custom",
  layer: "protocol",
  proposalId: 7,
  kind: "contract_call",
  type: "contract_call",
  title: "upgrade",
  summary: "upgrade",
  status: "pending",
  yesVotes: 0,
  noVotes: 0,
  yesWeight: 0,
  noWeight: 0,
  requiredYesVotes: 1,
  requiredYesWeight: 1,
  totalWeightSnapshot: 1,
  votes: [],
  payload: {}
};

function sendVote(wallet: InjectedXianWallet) {
  const call = voteCallFor(baseProposal.layer, baseProposal.proposalId, true, contracts);
  return sendGovernanceCall(wallet, { chainId: "chain-a", expectedSender: "me", ...call });
}

describe("wallet governance calls", () => {
  it("defaults missing contract names", () => {
    expect(resolveGovernanceContracts(null)).toEqual({
      governanceContract: "governance",
      membershipContract: "validators"
    });
    expect(resolveGovernanceContracts({ governanceContract: "gov" })).toEqual({
      governanceContract: "gov",
      membershipContract: "validators"
    });
  });

  it("submits protocol votes to the configured governance contract", async () => {
    const sendCall = vi.fn(async () => ({ txHash: "abc", submitted: true, admission: "unknown", finalized: true, receipt: { success: true } }));
    const wallet = { sendCall } as unknown as Parameters<typeof sendVote>[0];

    await sendVote(wallet);

    expect(sendCall).toHaveBeenCalledWith(
      {
        chainId: "chain-a",
        expectedSender: "me",
        contract: "custom_governance",
        function: "vote",
        kwargs: { proposal_id: 7, support: true }
      },
      { mode: "checktx", waitForTx: true },
    );
  });

  it("submits validator expirations to the configured membership contract", async () => {
    const sendCall = vi.fn(async () => ({ txHash: "abc", submitted: true, admission: "unknown", finalized: true, receipt: { success: true } }));
    const wallet = { sendCall } as unknown as Parameters<typeof submitExpire>[0];

    await submitExpire(wallet, { chainId: "chain-a", expectedSender: "me" }, contracts, "validator", 11);

    expect(sendCall).toHaveBeenCalledWith(
      {
        chainId: "chain-a",
        expectedSender: "me",
        contract: "custom_members",
        function: "expire_vote",
        kwargs: { proposal_id: 11 }
      },
      { mode: "checktx", waitForTx: true },
    );
  });

  it("asks for a wallet update when sender binding is unavailable", async () => {
    const request = vi.fn(async () => ({ capabilities: { sendCall: true } }));
    const wallet = new InjectedXianWallet({ request, on: vi.fn(), removeListener: vi.fn() });

    await expect(sendVote(wallet))
      .rejects.toMatchObject({ message: expect.stringContaining("Update the wallet"), cause: { code: 4200 } });
    expect(request).toHaveBeenCalledExactlyOnceWith({ method: "xian_getWalletInfo" });
  });
});

describe("wallet governance call outcomes", () => {
  const cases: Array<[string, Record<string, unknown>, string]> = [
    ["fails on-chain", { submitted: true, admission: "accepted", finalized: true, txHash: "abc",
      receipt: { success: false, message: "Proposal expired." } }, "Proposal expired."],
    ["is rejected by CheckTx", { submitted: true, admission: "rejected", finalized: false,
      message: "Nonce too low" }, "Nonce too low"],
    ["runs out of chi after the state changed", { submitted: true, admission: "accepted", finalized: true,
      txHash: "abc", receipt: { success: false, message: "'Out of chi.'" } },
      OUT_OF_CHI_MESSAGE]
  ];

  for (const [label, outcome, message] of cases) {
    it(`rejects a vote that ${label}`, async () => {
      const wallet = { sendCall: vi.fn(async () => outcome) } as unknown as Parameters<typeof sendVote>[0];
      await expect(sendVote(wallet)).rejects.toThrow(message);
    });

    it(`rejects an expiration that ${label}`, async () => {
      const wallet = { sendCall: vi.fn(async () => outcome) } as unknown as Parameters<typeof submitExpire>[0];
      await expect(submitExpire(wallet, { chainId: "chain-a", expectedSender: "me" }, contracts, "protocol", 7)).rejects.toThrow(message);
    });
  }

  it("does not offer a vote on a pending proposal whose expiry has passed", () => {
    const expired = {
      ...baseProposal,
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
      viewer: { account: "me", eligible: true, hasVoted: false, vote: null, weight: 1, isProposer: false }
    };
    expect(canVote(expired, "me")).toBe(false);
    expect(canExpire(expired)).toBe(true);
    const open = { ...expired, expiresAt: new Date(Date.now() + 60_000).toISOString() };
    expect(canVote(open, "me")).toBe(true);
  });
});

describe("vote eligibility from the vote matrix", () => {
  const open = { ...baseProposal, expiresAt: new Date(Date.now() + 60_000).toISOString() };
  const voter = (weight: string, vote: "yes" | "no" | null) =>
    ({ proposalId: 7, layer: "protocol" as const, voter: "me", weight, vote });

  it("lets a weighted account that has not voted vote when no viewer state is attached", () => {
    expect(canVote({ ...open, votes: [voter("3", null)] }, "me")).toBe(true);
  });

  it("refuses accounts that already voted, hold no weight or are not in the matrix", () => {
    expect(canVote({ ...open, votes: [voter("3", "yes")] }, "me")).toBe(false);
    expect(canVote({ ...open, votes: [voter("0", null)] }, "me")).toBe(false);
    expect(canVote({ ...open, votes: [] }, "me")).toBe(false);
    expect(canVote({ ...open, votes: [voter("3", null)] }, null)).toBe(false);
  });

  it("uses the matrix when the attached viewer state is for another account", () => {
    const viewer = { account: "other", eligible: true, hasVoted: false, vote: null, weight: 1, isProposer: false };
    expect(canVote({ ...open, viewer, votes: [voter("0", null)] }, "me")).toBe(false);
  });
});

describe("signing chain pinning", () => {
  it("signs only for the chain the console is reading", () => {
    expect(resolveSigningChainId("chain-a", "chain-a")).toBe("chain-a");
    expect(() => resolveSigningChainId("chain-b", "chain-a")).toThrow(ChainMismatchError);
    expect(() => resolveSigningChainId(null, "chain-a")).toThrow("connect wallet first");
  });

  it("refuses to sign while the console's chain id is unknown", () => {
    expect(() => resolveSigningChainId("chain-a", null)).toThrow(/chain id/i);
    expect(() => resolveSigningChainId("chain-a", undefined)).toThrow(/chain id/i);
  });
});
