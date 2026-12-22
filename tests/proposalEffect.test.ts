import { describe, expect, it } from "vitest";

import { proposalEffect } from "../src/client/proposalEffect";

describe("proposalEffect", () => {
  it("names the protocol and block of an upgrade", () => {
    expect(proposalEffect({ kind: "protocol_upgrade", protocol: 2, activationHeight: 1300 })).toBe(
      "Schedules protocol 2 from block 1300 once approved. Validators need a release that supports it before that block.",
    );
  });

  it("names the upgrade a cancellation stops", () => {
    expect(proposalEffect({ kind: "protocol_cancel", protocol: 2 })).toBe(
      "Cancels the scheduled upgrade to protocol 2 once approved, unless its cancel cutoff has passed.",
    );
  });

  it("says what a known validator vote does", () => {
    expect(proposalEffect({ kind: "validator_vote", type: "topic_vote" })).toBe(
      "Signal-only vote on a free-form topic. No chain state changes.",
    );
  });

  it("keeps the effects of the other kinds", () => {
    expect(proposalEffect({ kind: "state_patch", activationHeight: 9 })).toBe(
      "Schedules a state patch at block 9 once approved.",
    );
    expect(proposalEffect({ kind: "state_patch" })).toBe("Schedules a state patch once approved.");
    expect(
      proposalEffect({ kind: "contract_call", targetContract: "currency", targetFunction: "transfer" }),
    ).toBe("Executes currency.transfer immediately on approval.");
    expect(proposalEffect({ kind: "contract_call" })).toBe(
      "Executes contract.call immediately on approval.",
    );
    expect(proposalEffect({ kind: "validator_vote" })).toBe(
      "Applies a validator-set / policy change on approval.",
    );
  });
});
