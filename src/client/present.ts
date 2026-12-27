import { amountValue, formatAmount, isPastExpiry, isRecord, percent } from "../shared/format";
import type { ProposalDetail, ProposalStatus, ProposalSummary } from "../shared/types";
import { getVoteTypeSpec } from "./validatorVote";

export { formatAmount };

type Weight = number | string;
type Tally = Pick<
  ProposalSummary, "status" | "yesWeight" | "noWeight" | "requiredYesWeight" | "totalWeightSnapshot"
>;

export interface QuorumStanding {
  /** Shares of the total voting weight, in percent. */
  yesShare: number;
  noShare: number;
  thresholdShare: number;
  sentence: string;
}

export function quorumStanding(tally: Tally): QuorumStanding {
  const { yesWeight, noWeight, requiredYesWeight, totalWeightSnapshot } = tally;
  return {
    yesShare: percent(yesWeight, totalWeightSnapshot),
    noShare: percent(noWeight, totalWeightSnapshot),
    thresholdShare: percent(requiredYesWeight, totalWeightSnapshot),
    sentence: standingSentence(tally)
  };
}

function standingSentence({ status, yesWeight, requiredYesWeight }: Tally): string {
  if (status !== "pending") {
    return `${formatAmount(yesWeight)} yes, ${formatAmount(requiredYesWeight)} needed`;
  }
  const missing = BigInt(requiredYesWeight) - BigInt(yesWeight);
  return missing > 0n
    ? `${formatAmount(missing.toString())} more weight needed to pass`
    : "Enough weight to pass";
}

const MINUTE = 60_000;
const UNITS = [[24 * 60 * MINUTE, "d"], [60 * MINUTE, "h"], [MINUTE, "min"]] as const;

/** The largest whole units of a duration, for example `4 d 3 h`. */
function duration(milliseconds: number, units: number): string {
  let rest = milliseconds;
  const parts: string[] = [];
  for (const [size, name] of UNITS) {
    const count = Math.floor(rest / size);
    rest -= count * size;
    if (count > 0 || parts.length > 0) parts.push(count > 0 ? `${count} ${name}` : "");
  }
  return parts.slice(0, units).filter(Boolean).join(" ");
}

export function timeLeft(expiresAt: string | null | undefined, now = Date.now()): string | null {
  if (!expiresAt) return null;
  if (isPastExpiry(expiresAt, now)) return "Voting ended";
  return `Ends in ${timeUntil(expiresAt, now)}`;
}

/** The time to a moment ahead, in its two largest units. */
export function timeUntil(moment: string, now = Date.now()): string {
  return duration(Date.parse(moment) - now, 2) || "under a minute";
}

export function timeAgo(time: string | null | undefined, now = Date.now()): string | null {
  const then = Date.parse(time ?? "");
  if (!Number.isFinite(then)) return null;
  const age = duration(now - then, 1);
  return age && now > then ? `${age} ago` : "just now";
}

export function formatBps(bps: number | null | undefined): string {
  return bps == null ? "—" : `${bps / 100}%`;
}

export function humanize(value: string): string {
  const words = value.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const PROTOCOL_TYPES: Record<string, string> = {
  contract_call: "Contract call",
  state_patch: "State patch",
  protocol_upgrade: "Protocol upgrade",
  protocol_cancel: "Upgrade cancellation"
};

export function typeLabel(type: string): string {
  return PROTOCOL_TYPES[type] ?? getVoteTypeSpec(type)?.label ?? humanize(type);
}

export function policyLabel(key: string): string {
  const field = getVoteTypeSpec("update_policy")?.fields?.find(({ name }) => name === key);
  if (field) return field.label;
  // Malachite does not enforce the stored downtime settings.
  return key.startsWith("downtime_") ? `${humanize(key)} (inactive)` : humanize(key);
}

type Outcome = Pick<ProposalSummary, "status"> & Partial<Pick<ProposalSummary, "type" | "payout" | "expiresAt">>;

export type ProposalState = ProposalStatus | "payout_waiting" | "payout_cancelled" | "paid";

export const PAYOUT_STATE_LABELS: [ProposalState, string][] = [
  ["payout_waiting", "Payout waiting"], ["paid", "Paid out"], ["payout_cancelled", "Payout cancelled"]
];

const PAYOUT_STATES = { waiting: "payout_waiting", cancelled: "payout_cancelled", paid: "paid" } as const;

/** Where a proposal stands: with its payout, once the vote has started one, and else with the vote. */
export function proposalState({ status, type, payout }: Outcome): ProposalState {
  if (type !== "dao_payout" || status !== "approved") return status;
  // Without a record of its own, the payout ran with the vote.
  return payout ? PAYOUT_STATES[payout.status] : "paid";
}

export function statusLabel(proposal: Outcome, now = Date.now()): string {
  const state = proposalState(proposal);
  if (state !== "pending") return new Map(PAYOUT_STATE_LABELS).get(state) ?? humanize(state);
  return isPastExpiry(proposal.expiresAt, now) ? "Voting ended" : "Open";
}

/** What a proposal asks for. The payload of a validator vote is its whole on-chain record. */
export function contentRows({ type, arg, payload }: Pick<ProposalDetail, "type" | "arg" | "payload">) {
  return payloadRows(arg ?? payload, getVoteTypeSpec(type)?.scalar?.label);
}

/** The fields a proposal sets, as label and text. Absent fields are left out. */
export function payloadRows(payload: unknown, bareLabel = "Value"): [label: string, value: string][] {
  if (!isRecord(payload) || amountValue(payload) !== null) return rowsOf([[bareLabel, payload]]);
  return rowsOf(Object.entries(payload));
}

/** Fields that the proposal form names differently from the contract. */
const FIELD_LABELS = new Map([["kwargs", "Arguments"], ["uri", "URI"]]);

function rowsOf(entries: [string, unknown][]): [string, string][] {
  return entries
    .filter(([, value]) => value != null && value !== "")
    .map(([key, value]) => [FIELD_LABELS.get(key) ?? humanize(key), payloadText(value)]);
}

function payloadText(value: unknown): string {
  if (typeof value !== "object") return String(value);
  return String(amountValue(value) ?? JSON.stringify(value, null, 2));
}
