import { describe, expect, it } from "vitest";

import { activationWindow, adoptBundle, EMPTY_DRAFT, previewCall, type ProposalDraft } from "../src/client/proposalDraft";
import type { GovernanceOverview } from "../src/shared/types";

const CONTRACTS = { governanceContract: "governance", membershipContract: "validators" };
const BUNDLE = '{"version":1,"patch_id":"fix","activation_height":150,"changes":[{"key":"con_a.b","value":1}]}';

const preview = (draft: Partial<ProposalDraft>, earliest: bigint | null = null) =>
  previewCall({ ...EMPTY_DRAFT, ...draft }, CONTRACTS, earliest);

describe("previewCall", () => {
  const call = { template: "contract_call", targetContract: " currency ", targetFunction: " transfer ", summary: "Pay" } as const;

  it("trims the target of a contract call and passes its arguments", () => {
    expect(preview({ ...call, kwargsJson: '{"amount": 5}' })).toEqual({
      problem: null,
      call: {
        contract: "governance",
        function: "propose_contract_call",
        kwargs: { target_contract: "currency", target_function: "transfer", kwargs: { amount: 5 }, summary: "Pay" }
      }
    });
  });

  it.each<[Partial<ProposalDraft>, string]>([
    [{ ...call, targetContract: " " }, "Target contract is required"],
    [{ ...call, targetFunction: "" }, "Target function is required"],
    [{ ...call, kwargsJson: "[]" }, "Arguments must be a JSON object"],
    [{ template: "state_patch" }, "Patch id is required"],
    [{ template: "state_patch", patchId: "fix" }, "Bundle hash is required"],
    [{ template: "state_patch", patchId: "fix", bundleHash: "ab" }, "Activation height must be a positive integer"],
    [{ template: "protocol_cancel" }, "Protocol number must be a whole number of at least 2"],
    [{ voteType: "nonsense" }, "Unknown vote type"]
  ])("names the first thing missing from %j", (draft, problem) => {
    expect(preview(draft)).toEqual({ call: null, problem });
  });

  it("accepts a hash typed without its bundle", () => {
    const { call: patch } = preview(
      { template: "state_patch", patchId: " fix ", bundleHash: " ab ", activationHeight: "150", emergency: true, uri: "u" }, 150n);
    expect(patch?.kwargs).toEqual({
      patch_id: "fix", bundle_hash: "ab", activation_height: 150, summary: "", uri: "u", emergency: true
    });
  });

  it("refuses a height before the earliest activation", () => {
    expect(preview({ template: "state_patch", patchId: "fix", bundleHash: "ab", activationHeight: "149" }, 150n).problem)
      .toBe("Activation height must be ≥ 150.");
  });
});

describe("adoptBundle", () => {
  const adopted: Partial<ProposalDraft> = { template: "state_patch", bundleJson: BUNDLE, ...adoptBundle(BUNDLE) };
  const STALE = "Compute the hash for the current bundle or clear the JSON to enter a hash manually.";
  const FOREIGN = "Patch id and activation height must match the bundle used to compute this hash.";

  it("fills the proposal from the bundle", () => {
    expect(adopted).toMatchObject({ patchId: "fix", activationHeight: "150" });
    expect(preview(adopted).call?.kwargs).toMatchObject({ patch_id: "fix", bundle_hash: adopted.bundleHash });
  });

  it.each<[string, Partial<ProposalDraft>, string]>([
    ["the bundle text", { bundleJson: `${BUNDLE} ` }, STALE],
    ["the hash", { bundleHash: "ab" }, STALE],
    ["the patch id", { patchId: "other" }, FOREIGN],
    ["the height", { activationHeight: "151" }, FOREIGN],
    ["the height after clearing the bundle", { bundleJson: "", activationHeight: "151" }, FOREIGN]
  ])("refuses a later change of %s", (_, change, problem) => {
    expect(preview({ ...adopted, ...change }).problem).toBe(problem);
  });

  it("asks for the hash of a pasted bundle", () => {
    expect(preview({ template: "state_patch", bundleJson: BUNDLE, patchId: "fix", bundleHash: "ab" }).problem).toBe(STALE);
  });

  it("frees the fields once another hash is typed", () => {
    expect(preview({ ...adopted, bundleJson: "", bundleHash: "ab", patchId: "other" }).problem).toBeNull();
  });
});

describe("activationWindow", () => {
  const governance = {
    minPatchDelayBlocks: 20, emergencyPatchDelayBlocks: 5, minUpgradeDelayBlocks: 50, emergencyUpgradeDelayBlocks: 10
  };
  const at = (latestHeight: number | null, delays: object = governance) =>
    ({ chain: { latestHeight }, governance: delays }) as GovernanceOverview;

  it.each([
    ["state_patch", false, 121n], ["state_patch", true, 106n],
    ["protocol_upgrade", false, 151n], ["protocol_upgrade", true, 111n]
  ] as const)("adds the %s delay to the next block (emergency: %s)", (template, emergency, earliest) => {
    expect(activationWindow(at(100), { template, emergency })).toMatchObject({ nextHeight: 101n, earliest });
  });

  it.each([undefined, at(null), at(100, {})])("is unknown until the node reports height and delays", (overview) => {
    for (const template of ["state_patch", "protocol_upgrade"] as const) {
      for (const emergency of [false, true]) expect(activationWindow(overview, { template, emergency })).toBeNull();
    }
  });
});
