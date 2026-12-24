import { describe, expect, it } from "vitest";

import {
  contentRows, formatAmount, formatBps, humanize, payloadRows, policyLabel, quorumStanding, statusLabel,
  timeAgo, timeLeft, typeLabel
} from "../src/client/present";
import type { ProposalSummary } from "../src/shared/types";

const NOW = Date.parse("2026-01-10T00:00:00Z");
const at = (hours: number) => new Date(NOW + hours * 3_600_000).toISOString();

const standing = (patch: Partial<ProposalSummary> = {}) => quorumStanding({
  status: "pending", yesWeight: 43, noWeight: 14, requiredYesWeight: 67, totalWeightSnapshot: 100, ...patch
});

describe("quorum standing", () => {
  it("places both sides and the threshold on the total voting weight", () => {
    expect(standing()).toMatchObject({ yesShare: 43, noShare: 14, thresholdShare: 67 });
  });

  it("says how much weight an open proposal still needs", () => {
    expect(standing().sentence).toBe("24 more weight needed to pass");
    expect(standing({ yesWeight: 67 }).sentence).toBe("Enough weight to pass");
  });

  it("stays exact beyond the safe integer range", () => {
    expect(standing({
      yesWeight: "9007199254740993", requiredYesWeight: "9007199254740995", totalWeightSnapshot: "9007199254740999"
    }).sentence).toBe("2 more weight needed to pass");
  });

  it("reports the final tally once decided", () => {
    expect(standing({ status: "executed", yesWeight: 71 }).sentence).toBe("71 yes, 67 needed");
    expect(standing({ status: "rejected" }).sentence).toBe("43 yes, 67 needed");
  });
});

describe("time", () => {
  it.each([
    [100, "Ends in 4 d 4 h"], [48, "Ends in 2 d"], [25, "Ends in 1 d 1 h"], [24.5, "Ends in 1 d"], [17.5, "Ends in 17 h 30 min"],
    [0.2, "Ends in 12 min"], [0.001, "Ends in under a minute"], [0, "Voting ended"], [-3, "Voting ended"]
  ])("counts down %s hours as %s", (hours, text) => {
    expect(timeLeft(at(hours), NOW)).toBe(text);
  });

  it("has no countdown without an expiry", () => {
    expect(timeLeft(null, NOW)).toBeNull();
  });

  it.each([[-0.001, "just now"], [-0.5, "30 min ago"], [-5.9, "5 h ago"], [-60, "2 d ago"], [1, "just now"]])(
    "shows %s hours as %s", (hours, text) => {
      expect(timeAgo(at(hours), NOW)).toBe(text);
    });

  it("has no age for a missing or malformed time", () => {
    expect(timeAgo(null, NOW)).toBeNull();
    expect(timeAgo("soon", NOW)).toBeNull();
  });
});

describe("labels", () => {
  it("groups the integer digits only and keeps every digit", () => {
    expect(formatAmount("1234567.1234567")).toBe("1\u202f234\u202f567.1234567");
    expect(formatAmount(-1000)).toBe("-1\u202f000");
    expect(formatAmount(999)).toBe("999");
    expect(formatAmount(null)).toBe("—");
  });

  it("reads basis points as a percentage", () => {
    expect(formatBps(550)).toBe("5.5%");
    expect(formatBps(null)).toBe("—");
  });

  it("names types, statuses and policy keys in plain words", () => {
    expect(typeLabel("add_member")).toBe("Add validator");
    expect(typeLabel("protocol_cancel")).toBe("Upgrade cancellation");
    expect(typeLabel("something_new")).toBe("Something new");
    expect(policyLabel("max_active_set_churn")).toBe("Max active-set churn");
    expect(policyLabel("downtime_jail_blocks")).toBe("Downtime jail blocks (inactive)");
    expect(humanize("left")).toBe("Left");
  });

  it("separates open voting from voting that ended without being finalized", () => {
    expect(statusLabel({ status: "pending", expiresAt: at(1) }, NOW)).toBe("Open");
    expect(statusLabel({ status: "pending", expiresAt: at(-1) }, NOW)).toBe("Voting ended");
    expect(statusLabel({ status: "executed", expiresAt: at(-1) }, NOW)).toBe("Executed");
  });
});

describe("payload rows", () => {
  it("lists the set fields and unwraps exact numbers", () => {
    expect(payloadRows({
      contract_name: "currency", amount: { __fixed__: "1000.5" }, uri: null, bundle_hash: undefined,
      note: "", kwargs: { a: 1 }, emergency: false
    })).toEqual([
      ["Contract name", "currency"], ["Amount", "1000.5"], ["Arguments", '{\n  "a": 1\n}'], ["Emergency", "false"]
    ]);
  });

  it("shows a bare argument as one value", () => {
    expect(payloadRows("abcdef")).toEqual([["Value", "abcdef"]]);
    expect(payloadRows([1, 2])).toEqual([["Value", "[\n  1,\n  2\n]"]]);
    expect(payloadRows({ uri: "https://example.org" })).toEqual([["URI", "https://example.org"]]);
    expect(payloadRows({ __big_int__: "99999999999999999999" })).toEqual([["Value", "99999999999999999999"]]);
    expect(payloadRows(null)).toEqual([]);
  });

  it("shows what a validator vote proposes, not the chain's bookkeeping", () => {
    const record = (arg: unknown) => ({ arg, payload: { arg, voters: ["a"], yes_weight: 10 } });
    expect(contentRows({ type: "add_member", ...record("abcdef") })).toEqual([["Validator account", "abcdef"]]);
    expect(contentRows({ type: "update_policy", ...record({ max_validators: 24 }) })).toEqual([["Max validators", "24"]]);
    expect(contentRows({ type: "chi_cost_change", ...record(30) })).toEqual([["Value", "30"]]);
    expect(contentRows({ type: "chi_cost_change", ...record(0) })).toEqual([["Value", "0"]]);
    expect(contentRows({ type: "contract_call", payload: { target_contract: "currency" } }))
      .toEqual([["Target contract", "currency"]]);
  });
});
