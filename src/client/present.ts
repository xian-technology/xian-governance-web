import { amountValue, isPastExpiry, isRecord, percent } from "../shared/format";
import type { ProposalDetail, ProposalSummary } from "../shared/types";
import { getVoteTypeSpec } from "./validatorVote";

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
  return `Ends in ${duration(Date.parse(expiresAt) - now, 2) || "under a minute"}`;
}

export function timeAgo(time: string | null | undefined, now = Date.now()): string | null {
  const then = Date.parse(time ?? "");
  if (!Number.isFinite(then)) return null;
  const age = duration(now - then, 1);
  return age && now > then ? `${age} ago` : "just now";
}

/** Group the integer digits with thin spaces; the digits themselves never change. */
export function formatAmount(value: Weight | bigint | null | undefined): string {
  if (value == null) return "—";
  const [integer, ...fraction] = String(value).split(".");
  return [integer!.replace(/\B(?=(\d{3})+$)/g, "\u202f"), ...fraction].join(".");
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

export function statusLabel(
  proposal: Pick<ProposalSummary, "status" | "expiresAt">,
  now = Date.now(),
): string {
  if (proposal.status !== "pending") return humanize(proposal.status);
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
