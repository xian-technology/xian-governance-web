import { positiveAmount } from "../shared/format";
import type { ValidatorRecord } from "../shared/types";
import { formatDateTime } from "./components";
import { unbondUnlockPresentation } from "./validatorUnbonds";

const isLeaving = (validator: ValidatorRecord) =>
  Boolean(validator.pendingLeaveAt) || validator.status === "leaving";
const isUnbonding = (validator: ValidatorRecord) => BigInt(validator.pendingUnbondCount ?? 0) > 0n;
const hasSlashRecord = (validator: ValidatorRecord) =>
  positiveAmount(validator.totalSlashed) || Boolean(validator.lastEvidenceId);
const awaitsAdmission = (validator: ValidatorRecord) =>
  Boolean(validator.pendingRegistration) || validator.status === "pending";
const awaitsSelection = (validator: ValidatorRecord) =>
  !validator.active && validator.status === "approved";
const hasExited = (validator: ValidatorRecord) =>
  ["left", "removed", "withdrawn"].includes(validator.status ?? "");

export interface AttentionFacet {
  id: "jailed" | "leaving" | "unbonding" | "slashed";
  label: string;
  matches: (validator: ValidatorRecord) => boolean;
}

export const ATTENTION_FACETS: AttentionFacet[] = [
  { id: "jailed", label: "Jailed", matches: (validator) => Boolean(validator.jailed) },
  { id: "leaving", label: "Leaving", matches: isLeaving },
  { id: "unbonding", label: "Pending unbonds", matches: isUnbonding },
  { id: "slashed", label: "Slash history", matches: hasSlashRecord }
];

/** What needs someone's attention on a validator right now, or null. */
export function validatorAttention(validator: ValidatorRecord): string | null {
  if (isUnbonding(validator) && !validator.jailed && !isLeaving(validator)) {
    const count = validator.pendingUnbondCount;
    return `${count} unbond${String(count) === "1" ? "" : "s"}`;
  }
  const facet = ATTENTION_FACETS.find(({ matches }) => matches(validator));
  if (facet) return facet.label;
  if (awaitsAdmission(validator)) return "Awaiting admission";
  if (awaitsSelection(validator)) {
    return validator.selectionEligibleAtLastRebalance ? "Eligible at rebalance" : "Not yet eligible";
  }
  return null;
}

export function validatorNextStep(validator: ValidatorRecord): string {
  if (validator.jailed) {
    return "Review the jail reason and evidence, then use an approved unjail_member proposal before expecting selection.";
  }
  if (isLeaving(validator)) {
    const leaveAt = formatDateTime(validator.pendingLeaveAt) ?? "the on-chain leave time";
    return `Call leave() only after ${leaveAt}, then track every pending unbond through its unlock and claim.`;
  }
  return unbondUnlockPresentation(validator).nextStep ?? settledNextStep(validator);
}

function settledNextStep(validator: ValidatorRecord): string {
  if (awaitsAdmission(validator)) {
    return "Confirm profile, bond gates, and selection mode; then obtain governance approval or wait for the eligible rebalance epoch.";
  }
  if (awaitsSelection(validator)) {
    return validator.selectionEligibleAtLastRebalance
      ? "The candidate met the recorded selection gates at the last rebalance; verify the next rebalance and active-set churn limit."
      : `Wait until eligible epoch ${validator.eligibleAtEpoch ?? "—"} and verify bond and jail gates.`;
  }
  if (hasSlashRecord(validator)) {
    return "Reconcile the evidence identifier, slash destination, affected stake, and incident record before closing the event.";
  }
  if (hasExited(validator)) {
    return "Confirm that every validator/delegator unbond is tracked to claim. The unbond of the validator includes its registration payment.";
  }
  return "No validator-lifecycle action is indicated by the current on-chain record.";
}
