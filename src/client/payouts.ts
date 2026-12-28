import { amountUnits, sharePercent } from "../shared/amounts";
import { CONTRACT_OR_ACCOUNT, formatAmount, isPastExpiry, tokenName } from "../shared/format";
import type { ChainStatus, Holding, Payout, ProposalSummary, RecipientCheck } from "../shared/types";

/** Written into the `dao` contract; it has no variable that says so. */
export const PAYOUT_DELAY = "seven days";

export function payoutAmount({ amount, token }: Pick<Payout, "amount" | "token">): string {
  return `${formatAmount(amount)} ${tokenName(token)}`;
}

/** The clock that decides when a payout is due. This device's only stands in until the node reports it. */
export function chainNow(chain: ChainStatus | undefined): number {
  const time = Date.parse(chain?.latestBlockTime ?? "");
  return Number.isFinite(time) ? time : Date.now();
}

export function isDue({ payableAt }: Payout, now: number): boolean {
  return isPastExpiry(payableAt, now);
}

/** A payout whose wait has not started comes after all others. */
function dueTime({ payableAt }: Payout): number {
  return payableAt === null ? Number.MAX_VALUE : Date.parse(payableAt);
}

export type PayoutProposal = ProposalSummary & { payout: Payout };

/** Every payout that can still run, the next one first. */
export function waitingPayouts(proposals: ProposalSummary[]): PayoutProposal[] {
  return proposals
    .filter((proposal): proposal is PayoutProposal => proposal.payout?.status === "waiting")
    .sort((left, right) => dueTime(left.payout) - dueTime(right.payout));
}

/** What the connected account can do about a waiting payout, by its weight in the vote. */
export function cancelRight({ payout, viewer }: ProposalSummary): "open" | "used" | "none" {
  if (payout?.status !== "waiting" || !viewer || BigInt(viewer.weight) <= 0n) return "none";
  return payout.cancelledBy.includes(viewer.account) ? "used" : "open";
}

/** The weight still missing for a cancellation once `weight` more is added, or less than one. */
export function missingToCancel({ cancelledWeight, cancellingWeight }: Payout, weight: number | string): bigint {
  return BigInt(cancellingWeight) - BigInt(cancelledWeight) - BigInt(weight);
}

/** Something a voter or proposer should know about a payment. */
export interface PayoutNote {
  text: string;
  warn: boolean;
  /** The payment can only be lost, so it must not be proposed. */
  refused?: boolean;
}

/** How a payment compares with what the treasury holds of the token. */
export function shareNote(amount: number | string, holding: Holding, waits: boolean): PayoutNote {
  const { balance, token } = holding;
  const name = tokenName(token);
  const [asked, held] = [amountUnits(amount), amountUnits(balance)];
  if (asked === null || held === null) {
    return { warn: true, text: `What the treasury holds of ${name} can't be read. Check that this is the right token.` };
  }
  if (asked > held) {
    const effect = waits ? "The payout would wait until there is enough." : "The payout would fail.";
    return { warn: true, text: `The treasury holds only ${formatAmount(balance)} ${name}. ${effect}` };
  }
  return { warn: false, text: `That is ${sharePercent(amount, balance)} of the ${name} in the treasury (${formatAmount(balance)}).` };
}

/** Only names with the prefix can still be deployed; the others belong to the network. */
function missingContractNote(to: string): PayoutNote {
  return to.startsWith("con_")
    ? { warn: true, text: `Nobody has deployed ${to} yet. Whoever does gets the payout.` }
    : { warn: true, refused: true, text: `No contract is called ${to}, and nobody can create one with this name.` };
}

/** What the node knows about a recipient; null when it did not answer. */
export function recipientNote(to: string, check: RecipientCheck | null): PayoutNote {
  if (!CONTRACT_OR_ACCOUNT.test(to)) {
    return { warn: true, text: "The recipient is neither an address nor the name of a contract. The payout would be lost." };
  }
  if (!check) return { warn: true, text: "The recipient could not be checked. The node did not answer." };
  if (check.kind === "contract") {
    return check.known
      ? { warn: false, text: `${to} is a contract. Make sure that it can pay out what it receives.` }
      : missingContractNote(to);
  }
  if (check.old) {
    return {
      warn: true,
      text: "This looks like an old address without new keys. Nobody can spend from those on this network, so the payout would be lost. Ask the recipient for a new address."
    };
  }
  return check.known
    ? { warn: false, text: "The recipient has an account on this network." }
    : {
        warn: true,
        text: "No account is known at this address. If nobody has its key, the payout is lost. Ask the recipient to confirm the address."
      };
}

