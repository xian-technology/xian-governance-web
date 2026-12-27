import { useQuery } from "@tanstack/react-query";

import { amountValue, asString, CONTRACT_OR_ACCOUNT, isRecord } from "../shared/format";
import type { Payout, ProposalSummary } from "../shared/types";
import { getHolding, getRecipient } from "./api";
import { Section } from "./components";
import { useConsole, useTreasury } from "./console";
import { PAYOUT_DELAY, recipientNote, shareNote, type PayoutNote } from "./payouts";

export type PayoutRequest = Pick<Payout, "token" | "amount" | "to">;

/** The payment inside a `dao_payout` argument, or null for one the chain would refuse. */
export function payoutRequest(arg: unknown): PayoutRequest | null {
  if (!isRecord(arg)) return null;
  const [token, amount, to] = [asString(arg.contract_name), amountValue(arg.amount), asString(arg.to)];
  return token && amount !== null && to ? { token, amount, to } : null;
}

/** Compare a payment with the treasury and look up its recipient; null while the recipient is unknown. */
export function usePayoutNotes(request: PayoutRequest | null): PayoutNote[] | null {
  const { networkId } = useConsole();
  const treasury = useTreasury().data;
  const { token = "", amount = 0, to = "" } = request ?? {};
  const holding = useQuery({
    queryKey: ["holding", networkId, token],
    queryFn: () => getHolding(networkId, token),
    enabled: CONTRACT_OR_ACCOUNT.test(token)
  });
  const recipient = useQuery({
    queryKey: ["recipient", networkId, to],
    queryFn: () => getRecipient(networkId, to),
    enabled: CONTRACT_OR_ACCOUNT.test(to)
  });
  if (!request) return [];
  if (recipient.isLoading) return null;
  const notes = [recipientNote(to, recipient.data ?? null)];
  if (holding.data) notes.unshift(shareNote(amount, holding.data, treasury?.waits ?? true));
  return notes;
}

/** When an approved payout runs on this network. */
export function PayoutTiming() {
  const treasury = useTreasury().data;
  if (!treasury) return null;
  return (
    <p className="hint">
      {treasury.waits
        ? `The payout can run ${PAYOUT_DELAY} after its approval. Until it has run, the validators of the vote can cancel it.`
        : "The payout runs as soon as the vote is approved. Nobody can stop it after that."}
    </p>
  );
}

export function PayoutNotes({ notes }: { notes: PayoutNote[] | null }) {
  if (!notes) return <p className="hint">Checking the recipient.</p>;
  return notes.map(({ text, warn }) => <p key={text} className={warn ? "hint warn" : "hint"}>{text}</p>);
}

/** What voters should know about a payment that can still be stopped. */
export function PayoutOutlook({ proposal }: { proposal: ProposalSummary }) {
  const notes = usePayoutNotes(payoutRequest(proposal.arg));
  return (
    <Section title="Before you decide">
      <PayoutNotes notes={notes} />
      {proposal.status === "pending" ? <PayoutTiming /> : null}
    </Section>
  );
}
