import { describe, expect, it } from "vitest";

import {
  buildValidatorArg,
  getVoteTypeSpec,
  RECOVERY_VOTE_TYPES,
  VOTE_TYPE_SPECS
} from "../src/client/validatorVote";

describe("validator vote arg builder", () => {
  it("returns a bare account string for account-shaped votes", () => {
    const spec = getVoteTypeSpec("add_member")!;
    expect(buildValidatorArg(spec, { account: "abc123def456" }, "")).toBe("abc123def456");
  });

  it("requires the account field", () => {
    const spec = getVoteTypeSpec("remove_member")!;
    expect(() => buildValidatorArg(spec, {}, "")).toThrow(/required/i);
  });

  it("builds and validates a slash_member object", () => {
    const spec = getVoteTypeSpec("slash_member")!;
    expect(
      buildValidatorArg(spec, { member: "node-1-account", slash_bps: "500" }, ""),
    ).toEqual({ member: "node-1-account", slash_bps: 500 });
  });

  it("rejects out-of-range basis points", () => {
    const spec = getVoteTypeSpec("slash_member")!;
    expect(() =>
      buildValidatorArg(spec, { member: "node-1-account", slash_bps: "20000" }, ""),
    ).toThrow(/between 1 and 10000/);
  });

  it("rejects zero for slash_member basis points", () => {
    const spec = getVoteTypeSpec("slash_member")!;
    expect(() =>
      buildValidatorArg(spec, { member: "node-1-account", slash_bps: "0" }, ""),
    ).toThrow(/between 1 and 10000/);
  });

  it("rejects non-positive validator power", () => {
    const spec = getVoteTypeSpec("set_member_power")!;
    expect(() =>
      buildValidatorArg(spec, { member: "node-1-account", power: "0" }, ""),
    ).toThrow(/between 1 and 1000000000000/);
  });

  it("rejects a zero registration fee that would make register unusable", () => {
    const spec = getVoteTypeSpec("change_registration_fee")!;
    expect(() => buildValidatorArg(spec, { fee: "0" }, "")).toThrow(/positive/);
  });

  it("asks for a point when a fee has a comma", () => {
    const spec = getVoteTypeSpec("change_registration_fee")!;
    expect(() => buildValidatorArg(spec, { fee: "1,000" }, "")).toThrow("Use a point for decimals, like 1.5, and no commas.");
  });

  it("rejects non-positive update_policy fields that must be positive", () => {
    const spec = getVoteTypeSpec("update_policy")!;
    expect(() => buildValidatorArg(spec, { max_validators: "0" }, "")).toThrow(
      /between 1 and 64/,
    );
  });

  it("allows the validator-set cap of 64 and rejects a policy above it", () => {
    const spec = getVoteTypeSpec("update_policy")!;
    expect(buildValidatorArg(spec, { max_validators: "64" }, "")).toEqual({ max_validators: 64 });
    expect(() => buildValidatorArg(spec, { max_validators: "65" }, "")).toThrow(
      /between 1 and 64/,
    );
  });

  it("only includes filled update_policy fields and coerces types", () => {
    const spec = getVoteTypeSpec("update_policy")!;
    const arg = buildValidatorArg(
      spec,
      { max_validators: "12", manual_override_enabled: "true", power_mode: "requested" },
      "",
    );
    expect(arg).toEqual({
      max_validators: 12,
      manual_override_enabled: true,
      power_mode: "requested"
    });
  });

  it("offers slash and jail controls for native offenses", () => {
    const fields = getVoteTypeSpec("update_policy")!.fields!;
    expect(fields.map(({ name }) => name).filter(name => /_(slash_bps|jail)$/.test(name))).toEqual([
      "duplicate_vote_slash_bps", "duplicate_vote_jail"
    ]);
  });

  it("omits inactive downtime settings from the form and submitted policy", () => {
    const spec = getVoteTypeSpec("update_policy")!;
    expect(buildValidatorArg(spec, {
      power_mode: "equal",
      max_new_power_bps: "2000",
      downtime_jail_blocks: "500",
      downtime_slash_bps: "0",
      downtime_unjail_cooldown_hours: "24"
    }, "")).toEqual({
      power_mode: "equal",
      max_new_power_bps: 2000
    });
    expect(spec.fields!.some(({ name }) => name.startsWith("downtime_"))).toBe(false);
    expect(() => buildValidatorArg(spec, { downtime_jail_blocks: "500" }, "")).toThrow(/at least one field/);
  });

  it("accepts a bond margin above 100 percent as allowed by the chain", () => {
    const spec = getVoteTypeSpec("update_policy")!;
    expect(buildValidatorArg(spec, { min_bond_margin_bps: "15000" }, "")).toEqual({
      min_bond_margin_bps: 15000
    });
  });

  it("parses raw JSON for raw-shaped votes", () => {
    const spec = getVoteTypeSpec("change_types")!;
    const requested = [...RECOVERY_VOTE_TYPES, "topic_vote"];
    expect(buildValidatorArg(spec, {}, JSON.stringify(requested))).toEqual(requested);
  });

  it("validates raw vote payloads before simulation or signing", () => {
    const rewards = getVoteTypeSpec("reward_change")!;
    expect(buildValidatorArg(rewards, {}, "[0.70,0,0,0.30]")).toEqual([
      { __fixed__: "0.7" },
      0,
      0,
      { __fixed__: "0.3" }
    ]);
    expect(() => buildValidatorArg(rewards, {}, "[0.5,0.6,-0.1,0]")).toThrow(
      /non-negative numbers/,
    );

    const rewardSplit = getVoteTypeSpec("reward_change")!;
    for (const wrong of ["{}", "[1]", "[1,0,0,0,0]"]) {
      expect(() => buildValidatorArg(rewardSplit, {}, wrong)).toThrow("Reward split must contain exactly four values");
    }
    const voteTypes = getVoteTypeSpec("change_types")!;
    for (const wrong of ["{}", "[]"]) {
      expect(() => buildValidatorArg(voteTypes, {}, wrong)).toThrow("Vote types must be a non-empty list");
    }
    expect(() => buildValidatorArg(voteTypes, {}, '["topic_vote"]')).toThrow("Vote types must retain recovery type");

    const chi = getVoteTypeSpec("chi_cost_change")!;
    expect(() => buildValidatorArg(chi, {}, "0")).toThrow(/positive integer/);

    const types = getVoteTypeSpec("change_types")!;
    expect(() => buildValidatorArg(types, {}, '["topic_vote","topic_vote"]')).toThrow(
      /duplicates/,
    );
  });

  it.each(["0.0001", "7.0", "7e0", "-1", "1" + "0".repeat(61)])(
    "rejects a chi rate the node cannot use: %s",
    (rate) => {
      const spec = getVoteTypeSpec("chi_cost_change")!;
      expect(() => buildValidatorArg(spec, {}, rate)).toThrow(/chi cost/i);
    },
  );

  it("accepts the integer chi rate example and both bounds without rounding", () => {
    const spec = getVoteTypeSpec("chi_cost_change")!;
    expect(buildValidatorArg(spec, {}, spec.rawPlaceholder!)).toBe(500);
    expect(buildValidatorArg(spec, {}, "1")).toBe(1);
    const max = "9".repeat(61);
    expect(buildValidatorArg(spec, {}, max)).toEqual({ __big_int__: max });
  });

  it("checks the validator power and unbonding upper bounds before signing", () => {
    const power = getVoteTypeSpec("set_member_power")!;
    const policy = getVoteTypeSpec("update_policy")!;
    const member = "aa".repeat(32);
    expect(buildValidatorArg(power, { member, power: "1000000000000" }, "")).toEqual({
      member, power: 1_000_000_000_000
    });
    expect(() => buildValidatorArg(power, { member, power: "1000000000001" }, ""))
      .toThrow(/1000000000000/);
    expect(buildValidatorArg(policy, { unbonding_period_days: "106750" }, ""))
      .toEqual({ unbonding_period_days: 106750 });
    expect(() => buildValidatorArg(policy, { unbonding_period_days: "106751" }, ""))
      .toThrow(/106750/);
  });

  it("requires every immutable recovery vote type", () => {
    const spec = getVoteTypeSpec("change_types")!;
    for (const recoveryType of RECOVERY_VOTE_TYPES) {
      const remaining = RECOVERY_VOTE_TYPES.filter((type) => type !== recoveryType);
      expect(() => buildValidatorArg(spec, {}, JSON.stringify(remaining))).toThrow(
        new RegExp(recoveryType),
      );
    }
  });

  it("allows configurable non-recovery vote types to change", () => {
    const spec = getVoteTypeSpec("change_types")!;
    const requested = [...RECOVERY_VOTE_TYPES, "topic_vote"];
    expect(buildValidatorArg(spec, {}, JSON.stringify(requested))).toEqual(requested);
  });

  it("covers every chain-supported vote type", () => {
    const supported = [
      "add_member",
      "remove_member",
      "jail_member",
      "unjail_member",
      "slash_member",
      "set_member_power",
      "change_registration_fee",
      "reward_change",
      "dao_payout",
      "chi_cost_change",
      "change_types",
      "update_policy",
      "topic_vote"
    ];
    const present = new Set(VOTE_TYPE_SPECS.map((spec) => spec.value));
    for (const type of supported) {
      expect(present.has(type)).toBe(true);
    }
  });
});

it("refuses a payout without a token, a positive amount and a possible recipient", () => {
  const dao = getVoteTypeSpec("dao_payout")!;
  const build = (values: Record<string, string>) =>
    () => buildValidatorArg(dao, { contract_name: "currency", amount: "1000", to: "con_pay", ...values }, "");
  expect(build({})()).toEqual({ contract_name: "currency", amount: { __fixed__: "1000" }, to: "con_pay" });
  expect(build({ to: "AB".repeat(32) })()).toMatchObject({ to: "ab".repeat(32) });
  expect(build({ contract_name: "" })).toThrow("Token is required");
  expect(build({ contract_name: "Con Usd" })).toThrow("Token must be the name of a contract");
  expect(build({ contract_name: "a".repeat(30) + "-" })).toThrow("Token must be the name of a contract");
  expect(build({ amount: "0" })).toThrow("Amount must be positive");
  expect(build({ amount: "1,5" })).toThrow(/Amount/);
  expect(build({ to: "" })).toThrow("Recipient is required");
  expect(build({ to: "dao" })).toThrow("The treasury can't pay itself");
  for (const to of ["<account>", "two words", "0xab", "1".repeat(63), "Con_pay"]) {
    expect(build({ to })).toThrow("Recipient must be an address of 64 characters or the name of a contract");
  }
});

it("keeps fractional DAO and registration fees exact and checks the final reward unit", () => {
  const amount = "9007199254740993.123456789012345678901234567891";
  const dao = buildValidatorArg(getVoteTypeSpec("dao_payout")!,
    { contract_name: "currency", amount, to: "recipient" }, "");
  expect(dao).toEqual({ contract_name: "currency", amount: { __fixed__: amount }, to: "recipient" });
  expect(buildValidatorArg(getVoteTypeSpec("change_registration_fee")!, { fee: ".25" }, ""))
    .toEqual({ __fixed__: "0.25" });
  const reward = getVoteTypeSpec("reward_change")!;
  const nearest = "0." + "9".repeat(30);
  expect(() => buildValidatorArg(reward, {}, `[${nearest},0,0,0]`)).toThrow(/sum to 1/);
  expect(buildValidatorArg(reward, {}, `[${nearest},1e-30,0,0]`)).toEqual([
    { __fixed__: nearest }, { __fixed__: "0." + "0".repeat(29) + "1" }, 0, 0
  ]);
  expect(buildValidatorArg(getVoteTypeSpec("update_policy")!,
    { min_total_bond: "9007199254740993" }, ""))
    .toEqual({ min_total_bond: { __big_int__: "9007199254740993" } });
});
