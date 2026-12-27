import { fixed, NO_COMMAS, normalizeXianRecipient, parseContractJson } from "@xian-tech/client";

import { amountUnits } from "../shared/amounts";
import { amountValue, CONTRACT_NAME, CONTRACT_OR_ACCOUNT, NATIVE_TOKEN } from "../shared/format";

// Typed schema + argument builder for `validators.propose_vote`.
//
// Each validator-governance vote type expects a differently-shaped `arg`.
// Encoding that shape here lets the create wizard render typed inputs and
// validate locally before a wallet signature, instead of forcing operators to
// hand-write raw JSON that only fails once it reverts on chain.

export type FieldKind = "account" | "amount" | "int" | "bps" | "text" | "bool" | "enum" | "token" | "recipient";

export interface FieldSpec {
  name: string;
  label: string;
  kind: FieldKind;
  required?: boolean;
  hint?: string;
  options?: string[];
  min?: number;
  max?: number;
  /** Filled in when the vote type is chosen. */
  initial?: string;
}

export type VoteArgShape = "account" | "scalar" | "fields" | "raw";

export interface VoteTypeSpec {
  value: string;
  label: string;
  description: string;
  /** Whether finalization changes the validator set / policy (UI danger cue). */
  dangerous?: boolean;
  shape: VoteArgShape;
  /** For `account` / `int` shapes: the single scalar field. */
  scalar?: FieldSpec;
  /** For `fields` shape: typed object members. */
  fields?: FieldSpec[];
  /** For `raw` shape: placeholder JSON shown in the escape-hatch editor. */
  rawPlaceholder?: string;
}

const SELECTION_MODES = ["manual", "auto_top_n", "hybrid"];
const POWER_MODES = ["equal", "requested", "stake_weighted"];

export const RECOVERY_VOTE_TYPES = [
  "add_member",
  "remove_member",
  "jail_member",
  "unjail_member",
  "slash_member",
  "set_member_power",
  "change_registration_fee",
  "chi_cost_change",
  "change_types",
  "update_policy"
] as const;

export const VOTE_TYPE_SPECS: VoteTypeSpec[] = [
  {
    value: "topic_vote",
    label: "Topic vote",
    description: "Signal-only vote on a free-form topic. No chain state changes.",
    shape: "fields",
    fields: [{ name: "topic", label: "Topic", kind: "text", required: true }]
  },
  {
    value: "add_member",
    label: "Add validator",
    description: "Promote a pending/approved candidate into the active set.",
    dangerous: true,
    shape: "account",
    scalar: {
      name: "account",
      label: "Validator account",
      kind: "account",
      required: true,
      hint: "Account with a pending registration."
    }
  },
  {
    value: "remove_member",
    label: "Remove validator",
    description: "Remove an active validator and unbond its stake.",
    dangerous: true,
    shape: "account",
    scalar: {
      name: "account",
      label: "Validator account",
      kind: "account",
      required: true,
      hint: "Must currently be active."
    }
  },
  {
    value: "jail_member",
    label: "Jail validator",
    description: "Jail a validator, removing it from the active set.",
    dangerous: true,
    shape: "fields",
    fields: [
      { name: "member", label: "Validator account", kind: "account", required: true },
      { name: "reason", label: "Reason", kind: "text" }
    ]
  },
  {
    value: "unjail_member",
    label: "Unjail validator",
    description: "Clear a validator's jailed flag.",
    shape: "account",
    scalar: { name: "account", label: "Validator account", kind: "account", required: true }
  },
  {
    value: "slash_member",
    label: "Slash validator",
    description: "Slash a validator's bonded stake by a basis-point fraction.",
    dangerous: true,
    shape: "fields",
    fields: [
      { name: "member", label: "Validator account", kind: "account", required: true },
      {
        name: "slash_bps",
        label: "Slash (bps)",
        kind: "bps",
        required: true,
        min: 1,
        max: 10000,
        hint: "1-10000"
      },
      { name: "reason", label: "Reason", kind: "text" },
      { name: "infraction_height", label: "Infraction height", kind: "int", min: 0 }
    ]
  },
  {
    value: "set_member_power",
    label: "Set validator power",
    description: "Override an active validator's voting power.",
    dangerous: true,
    shape: "fields",
    fields: [
      { name: "member", label: "Validator account", kind: "account", required: true },
      { name: "power", label: "Power", kind: "int", required: true, min: 1, max: 1_000_000_000_000 }
    ]
  },
  {
    value: "change_registration_fee",
    label: "Change registration fee",
    description: "Set the payment for a registration. It becomes the first self bond of the validator.",
    shape: "scalar",
    scalar: {
      name: "fee",
      label: "Registration fee",
      kind: "amount",
      required: true
    }
  },
  {
    value: "update_policy",
    label: "Update policy",
    description: "Change validator-set selection and bonding policy. Only filled fields are applied.",
    dangerous: true,
    shape: "fields",
    fields: [
      { name: "selection_mode", label: "Selection mode", kind: "enum", options: SELECTION_MODES },
      { name: "max_validators", label: "Max validators", kind: "int", min: 1, max: 64 },
      { name: "power_mode", label: "Power mode", kind: "enum", options: POWER_MODES },
      { name: "rebalance_interval", label: "Rebalance interval", kind: "int", min: 1 },
      { name: "activation_delay_epochs", label: "Activation delay (epochs)", kind: "int", min: 0 },
      { name: "unbonding_period_days", label: "Unbonding period (days)", kind: "int", min: 0, max: 106_750 },
      { name: "min_self_bond", label: "Min self bond", kind: "int", min: 0 },
      { name: "min_total_bond", label: "Min total bond", kind: "int", min: 0 },
      { name: "max_commission_bps", label: "Max commission (bps)", kind: "bps", min: 0, max: 10000 },
      { name: "max_active_set_churn", label: "Max active-set churn", kind: "int", min: 0 },
      { name: "min_bond_margin_bps", label: "Min bond margin (bps)", kind: "int", min: 0 },
      { name: "manual_override_enabled", label: "Manual override enabled", kind: "bool" },
      { name: "slash_destination", label: "Slash destination", kind: "text" },
      { name: "duplicate_vote_slash_bps", label: "Duplicate-vote slash (bps)", kind: "bps", min: 0, max: 10000 },
      { name: "duplicate_vote_jail", label: "Duplicate-vote jail", kind: "bool" },
      { name: "max_new_power_bps", label: "Max new voting power (bps)", kind: "bps" }
    ]
  },
  {
    value: "reward_change",
    label: "Reward change",
    description:
      "Set the reward split between validators, burn, foundation and developer, in that order: " +
      "four non-negative ratios summing to 1.",
    shape: "raw",
    rawPlaceholder: "[0.70, 0, 0, 0.30]"
  },
  {
    value: "dao_payout",
    label: "Treasury payout",
    description: "Pay tokens from the treasury to an account or a contract.",
    shape: "fields",
    fields: [
      { name: "contract_name", label: "Token", kind: "token", required: true, initial: NATIVE_TOKEN },
      { name: "amount", label: "Amount", kind: "amount", required: true },
      { name: "to", label: "Recipient", kind: "recipient", required: true, hint: "Address of an account, or name of a contract" }
    ]
  },
  {
    value: "chi_cost_change",
    label: "Chi cost change",
    description: "Set the integer number of chi per XIAN.",
    shape: "raw",
    rawPlaceholder: "500"
  },
  {
    value: "change_types",
    label: "Change vote types",
    description:
      "Replace configurable vote types. Membership, safety, power, fee, chi-cost, vote-surface, and policy recovery types are immutable.",
    dangerous: true,
    shape: "raw",
    rawPlaceholder:
      '["add_member","remove_member","jail_member","unjail_member","slash_member","set_member_power","change_registration_fee","chi_cost_change","change_types","update_policy","topic_vote"]'
  }
];

export function getVoteTypeSpec(value: string): VoteTypeSpec | undefined {
  return VOTE_TYPE_SPECS.find((spec) => spec.value === value);
}

/**
 * Build and validate the `arg` for a validator vote from typed field values.
 * Throws an Error with a human-readable message on validation failure.
 */
export function buildValidatorArg(
  spec: VoteTypeSpec,
  values: Record<string, string>,
  rawJson: string,
): unknown {
  if (spec.shape === "raw") {
    const arg = parseJson(rawJson);
    RAW_ARGUMENT_CHECKS[spec.value]?.(arg);
    return arg;
  }
  if (spec.scalar) return coerceField(spec.scalar, values[spec.scalar.name] ?? "");
  const arg: Record<string, unknown> = {};
  for (const field of spec.fields ?? []) {
    const raw = (values[field.name] ?? "").trim();
    if (raw === "") {
      if (field.required) {
        throw new Error(`${field.label} is required`);
      }
      continue;
    }
    arg[field.name] = coerceField(field, raw);
  }
  if (Object.keys(arg).length === 0) {
    throw new Error("Provide at least one field");
  }
  return arg;
}

type FieldParser = (value: string, field: FieldSpec) => unknown;

const FIELD_PARSERS: Record<FieldKind, FieldParser> = {
  text: (value) => value,
  amount: parseAmount,
  int: parseInteger,
  bps: (value, field) => parseInteger(value, { min: 0, max: 10000, ...field }),
  bool: (value, { label }) => {
    if (value !== "true" && value !== "false") throw new Error(`${label} must be true or false`);
    return value === "true";
  },
  enum: (value, { label, options }) => {
    if (options && !options.includes(value)) throw new Error(`${label} must be one of ${options.join(", ")}`);
    return value;
  },
  account: (value, { label }) => {
    if (value.length < 3) throw new Error(`${label} looks too short`);
    return value;
  },
  token: (value, { label }) => {
    if (!CONTRACT_NAME.test(value)) throw new Error(`${label} must be the name of a contract`);
    return value;
  },
  recipient: requireRecipient
};

function coerceField(field: FieldSpec, rawValue: string): unknown {
  const value = rawValue.trim();
  if (value === "" && field.required) {
    throw new Error(`${field.label} is required`);
  }
  return FIELD_PARSERS[field.kind](value, field);
}

function parseAmount(value: string, { label }: FieldSpec): unknown {
  if (value.includes(",")) throw new Error(`${label}: ${NO_COMMAS}`);
  const amount = fixed(value);
  if (amount.__fixed__ === "0" || amount.__fixed__.startsWith("-")) {
    throw new Error(`${label} must be positive`);
  }
  return amount;
}

function parseInteger(value: string, field: FieldSpec): unknown {
  if (!/^-?\d+$/.test(value)) throw new Error(`${field.label} must be an integer`);
  const integer = BigInt(value);
  validateRange(field, integer);
  return parseContractJson(integer.toString());
}

function validateRange(field: FieldSpec, value: bigint): void {
  const { min, max } = field;
  if (min != null && value < min) {
    throw new Error(`${field.label} must be ${rangeLabel(min, max)}`);
  }
  if (max != null && value > max) {
    throw new Error(`${field.label} must be ${rangeLabel(min, max)}`);
  }
}

function rangeLabel(min?: number, max?: number): string {
  if (min != null && max != null) {
    return `an integer between ${min} and ${max}`;
  }
  if (min != null) {
    return `an integer >= ${min}`;
  }
  if (max != null) {
    return `an integer <= ${max}`;
  }
  return "an integer";
}

function parseJson(value: string): unknown {
  try {
    return parseContractJson(value);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new Error("Argument JSON is not valid JSON");
  }
}

function voteInteger(value: unknown): bigint | null {
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value);
  if (isPlainRecord(value) && typeof value.__big_int__ === "string") return BigInt(value.__big_int__);
  return null;
}

/** Arguments typed as JSON that the chain would refuse, or accept and lose. */
const RAW_ARGUMENT_CHECKS: Partial<Record<string, (arg: unknown) => void>> = {
  reward_change: requireRewardSplit,
  chi_cost_change: requireChiCost,
  change_types: requireVoteTypes
};

function requireRewardSplit(arg: unknown): void {
  if (!Array.isArray(arg) || arg.length !== 4) {
    throw new Error("Reward split must contain exactly four values");
  }
  const amounts = arg.map((ratio) => amountUnits(amountValue(ratio)));
  if (!amounts.every((amount): amount is bigint => amount !== null && amount >= 0n)) {
    throw new Error("Reward split values must be non-negative numbers");
  }
  if (amounts.reduce((sum, amount) => sum + amount, 0n) !== amountUnits(1)) {
    throw new Error("Reward split values must sum to 1");
  }
}

/** The chain accepts any text as a recipient, and a payout to an unowned name is lost. */
function requireRecipient(value: string): string {
  const to = normalizeXianRecipient(value);
  if (to === "dao") throw new Error("The treasury can't pay itself");
  if (!CONTRACT_OR_ACCOUNT.test(to)) {
    throw new Error("Recipient must be an address of 64 characters or the name of a contract");
  }
  return to;
}

function requireChiCost(arg: unknown): void {
  const rate = voteInteger(arg);
  if (rate === null || rate <= 0n || rate >= 10n ** 61n) {
    throw new Error("Chi cost must be a positive integer with at most 61 digits");
  }
}

function requireVoteTypes(arg: unknown): void {
  if (!Array.isArray(arg) || arg.length === 0) {
    throw new Error("Vote types must be a non-empty list");
  }
  const values = arg.map((value) => {
    requireNonEmptyString(value, "Vote type");
    return value as string;
  });
  if (new Set(values).size !== values.length) {
    throw new Error("Vote types must not contain duplicates");
  }
  for (const recoveryType of RECOVERY_VOTE_TYPES) {
    if (!values.includes(recoveryType)) {
      throw new Error(`Vote types must retain recovery type ${recoveryType}`);
    }
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireNonEmptyString(value: unknown, label: string): void {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }
}
