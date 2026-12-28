import { useMutation } from "@tanstack/react-query";
import { UnconfirmedError, useToasts } from "@xian-tech/web-kit";
import { useState, type ReactNode } from "react";

import { isPastExpiry, tokenName } from "../shared/format";
import type { Payout } from "../shared/types";
import { CancelTrack } from "./CancelTrack";
import { CopyButton, formatMoment, SendingProblem } from "./components";
import { useConsole, useRefreshProposals } from "./console";
import {
  cancelRight, chainNow, isDue, missingToCancel, PAYOUT_DELAY, payoutAmount, type PayoutProposal
} from "./payouts";
import { formatAmount, timeUntil } from "./present";
import { payoutCallFor, resolveSigningChainId, sendGovernanceCall, type PayoutAction } from "./wallet";

/** Where an approved payout stands, and what the connected account can do about it. */
export function PayoutPanel({ proposal }: { proposal: PayoutProposal }) {
  const { networkId, wallet, overview } = useConsole();
  const { payout } = proposal;
  const now = chainNow(overview?.chain);
  // A question asked for one account or chain must not be answered by another.
  const scope = [networkId, wallet.account, wallet.chainId, proposal.proposalId].join();
  return (
    <section className="ballot payout" aria-label="Payout">
      <p className="payout-amount"><strong>{formatAmount(payout.amount)}</strong> {tokenName(payout.token)}</p>
      <Recipient to={payout.to} />
      <PayoutStanding payout={payout} now={now} />
      <PayoutActions key={scope} proposal={proposal} due={isDue(payout, now)} />
    </section>
  );
}

function Recipient({ to }: { to: string }) {
  return (
    <p className="payout-recipient">
      to <code>{to}</code> <CopyButton value={to} label="Copy recipient" iconOnly />
    </p>
  );
}

function PayoutStanding({ payout, now }: { payout: Payout; now: number }) {
  if (payout.status === "paid") return <p className="ballot-line">The payout has run.</p>;
  if (payout.status === "cancelled") {
    return (
      <p className="ballot-line">
        The validators cancelled the payout. Nothing was paid.
        <span>{formatAmount(payout.cancelledWeight)} voting weight cancelled it.</span>
      </p>
    );
  }
  return (
    <>
      <PayoutWait payout={payout} now={now} />
      {payout.covered === false ? (
        <div className="notice error">
          The treasury does not hold enough {tokenName(payout.token)}. The payout keeps waiting until it does.
        </div>
      ) : null}
      <CancelTrack payout={payout} />
    </>
  );
}

function PayoutWait({ payout: { payableAt, covered }, now }: { payout: Payout; now: number }) {
  if (payableAt === null) return <p className="ballot-line">The wait of {PAYOUT_DELAY} starts with the next block.</p>;
  const date = formatMoment(payableAt);
  if (!isPastExpiry(payableAt, now)) {
    return (
      <p className="ballot-line">
        Can run in {timeUntil(payableAt, now)}
        <span>Not before {date}. Then any account can start it.</span>
      </p>
    );
  }
  return (
    <p className="ballot-line">
      {covered === false ? "The wait is over." : "The wait is over. Any account can start the payout."}
      <span>It ended on {date}.</span>
    </p>
  );
}

const ACTIONS: Record<PayoutAction, { question: string; confirm: string; done: string }> = {
  cancel: { question: "Cancel this payout?", confirm: "Yes, cancel it", done: "Cancellation recorded" },
  pay: { question: "Pay out now?", confirm: "Yes, pay out", done: "Paid out" }
};

function usePayoutSubmission(proposal: PayoutProposal) {
  const { wallet, overview } = useConsole();
  const refresh = useRefreshProposals();
  const { push } = useToasts();
  return useMutation({
    mutationFn: async (action: PayoutAction) => {
      if (!wallet.wallet || !wallet.account) throw new Error("Connect a wallet first.");
      const chainId = resolveSigningChainId(wallet.chainId, overview?.chain.chainId);
      return sendGovernanceCall(wallet.wallet, {
        chainId, expectedSender: wallet.account, ...payoutCallFor(action, proposal.proposalId)
      });
    },
    onSuccess: (_result, action) => {
      push({ kind: "success", title: ACTIONS[action].done, message: payoutAmount(proposal.payout) });
    },
    // A refusal usually means that somebody else was faster, so show what is true now.
    onSettled: refresh
  });
}

function PayoutActions({ proposal, due }: { proposal: PayoutProposal; due: boolean }) {
  const [asked, setAsked] = useState<PayoutAction | null>(null);
  const submission = usePayoutSubmission(proposal);
  if (proposal.payout.status !== "waiting") {
    // A call without a receipt may be the one that ran, so it lost to nobody.
    return submission.error && !(submission.error instanceof UnconfirmedError)
      ? <p className="viewer-status">Another account was faster. Your call changed nothing.</p> : null;
  }
  if (submission.isPending) {
    return <p className="waiting-line" role="status">Approve the call in your wallet, then wait for its block.</p>;
  }
  if (asked) {
    return (
      <Question action={asked} proposal={proposal} onBack={() => setAsked(null)} onConfirm={() => {
        setAsked(null);
        submission.mutate(asked);
      }} />
    );
  }
  return (
    <div className="vote-actions">
      {submission.error ? <SendingProblem error={submission.error} /> : null}
      <Choices proposal={proposal} payable={due && proposal.payout.covered !== false} onAsk={setAsked} />
    </div>
  );
}

function Choices({ proposal, payable, onAsk }: {
  proposal: PayoutProposal;
  payable: boolean;
  onAsk: (action: PayoutAction) => void;
}) {
  const { wallet } = useConsole();
  if (!wallet.account) {
    return (
      <button type="button" className="button primary" onClick={wallet.connect} disabled={wallet.connecting}>
        {payable ? "Connect wallet to pay out" : "Connect wallet to cancel"}
      </button>
    );
  }
  const right = cancelRight(proposal);
  return (
    <>
      {payable ? <button type="button" className="button primary" onClick={() => onAsk("pay")}>Pay out</button> : null}
      {right === "open" ? (
        <button type="button" className="button danger" onClick={() => onAsk("cancel")}>Cancel payout</button>
      ) : null}
      <p className="viewer-status">{CANCEL_RIGHTS[right](proposal)}</p>
    </>
  );
}

const CANCEL_RIGHTS: Record<ReturnType<typeof cancelRight>, (proposal: PayoutProposal) => ReactNode> = {
  open: ({ viewer }) => `You can cancel it with your weight of ${formatAmount(viewer?.weight)}, however you voted.`,
  used: () => "You cancelled this payout.",
  none: () => "Only the validators of this vote can cancel it."
};

/** Names amount and recipient once more, before the wallet opens. */
function Question({ action, proposal, onBack, onConfirm }: {
  action: PayoutAction;
  proposal: PayoutProposal;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const { payout, viewer } = proposal;
  const { question, confirm } = ACTIONS[action];
  return (
    <div className="payout-question" role="group" aria-label={question}>
      <strong>{question}</strong>
      <p>
        <b>{payoutAmount(payout)}</b> to <code>{payout.to}</code>
      </p>
      <p>{action === "pay" ? "The treasury pays at once. This can't be undone." : cancelEffect(payout, viewer?.weight ?? 0)}</p>
      <div className="review-actions">
        <button type="button" className="button" autoFocus onClick={onBack}>Go back</button>
        <button type="button" className={action === "pay" ? "button primary" : "button danger"} onClick={onConfirm}>{confirm}</button>
      </div>
    </div>
  );
}

function cancelEffect(payout: Payout, weight: number | string): string {
  const missing = missingToCancel(payout, weight);
  return missing > 0n
    ? `Your weight of ${formatAmount(weight)} counts. ${formatAmount(missing)} more is needed after it. You can't take this back.`
    : `With your weight of ${formatAmount(weight)} the payout is cancelled for good.`;
}
