import { describe, expect, it } from "vitest";

import { ATTENTION_FACETS, validatorAttention, validatorNextStep } from "../src/client/validatorLifecycle";
import type { ValidatorRecord } from "../src/shared/types";

const validator = (patch: Partial<ValidatorRecord> = {}): ValidatorRecord =>
  ({ account: "a", active: true, status: "active", power: 1, ...patch });

describe("validator lifecycle guidance", () => {
  it.each<[Partial<ValidatorRecord>, string | null, RegExp]>([
    [{}, null, /No validator-lifecycle action/],
    [{ jailed: true, pendingLeaveAt: "2026-01-01T00:00:00Z" }, "Jailed", /unjail_member/],
    [{ status: "leaving" }, "Leaving", /leave\(\) only after the on-chain leave time/],
    [{ pendingUnbondCount: 1 }, "1 unbond", /anchor the unlock time/],
    [{ pendingUnbondCount: "2" }, "2 unbonds", /anchor the unlock time/],
    [{ totalSlashed: "0.5" }, "Slash history", /Reconcile the evidence/],
    [{ lastEvidenceId: "e" }, "Slash history", /Reconcile the evidence/],
    [{ active: false, status: "pending" }, "Awaiting admission", /governance approval/],
    [{ active: false, status: "approved", selectionEligibleAtLastRebalance: true }, "Eligible at rebalance", /next rebalance/],
    [{ active: false, status: "approved", eligibleAtEpoch: 9 }, "Not yet eligible", /epoch 9/],
    [{ active: false, status: "withdrawn" }, null, /includes its registration payment/]
  ])("%j", (patch, attention, nextStep) => {
    expect(validatorAttention(validator(patch))).toBe(attention);
    expect(validatorNextStep(validator(patch))).toMatch(nextStep);
  });

  it("counts a validator under each concern that applies", () => {
    const matching = (patch: Partial<ValidatorRecord>) =>
      ATTENTION_FACETS.filter((facet) => facet.matches(validator(patch))).map((facet) => facet.id);
    expect(matching({})).toEqual([]);
    expect(matching({ jailed: true, status: "leaving", pendingUnbondCount: 1, totalSlashed: 1 }))
      .toEqual(["jailed", "leaving", "unbonding", "slashed"]);
  });
});
