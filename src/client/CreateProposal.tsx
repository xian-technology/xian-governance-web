import { useToasts } from "@xian-tech/web-kit";
import { Check } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { simulate } from "./api";
import { CopyButton, PageHeader, SendingProblem } from "./components";
import { type ConsoleSession, useConsole, useRefreshProposals } from "./console";
import { PayoutNotes, payoutRequest, PayoutTiming, usePayoutNotes } from "./PayoutChecks";
import type { PayoutNote } from "./payouts";
import { formatAmount } from "./present";
import {
  activationWindow, EMPTY_DRAFT, previewCall,
  type CallPreview, type ProposalCall, type ProposalDraft, type Template
} from "./proposalDraft";
import { ProposalFields } from "./ProposalFields";
import { navigate } from "./router";
import { resolveGovernanceContracts, resolveSigningChainId, sendGovernanceCall } from "./wallet";

const TEMPLATES: { value: Template; title: string; description: string }[] = [
  { value: "validator_vote", title: "Validator governance", description: "Add or remove validators, change policy, fees or rewards, or ask for a signal." },
  { value: "contract_call", title: "Contract call", description: "Run one function of a contract as governance." },
  { value: "state_patch", title: "State patch", description: "Correct stored chain state with a reviewed bundle." },
  { value: "protocol_upgrade", title: "Protocol upgrade", description: "Schedule a new protocol version for a future block." },
  { value: "protocol_cancel", title: "Upgrade cancellation", description: "Stop an upgrade that is already scheduled." }
];

export function CreateProposal() {
  const { overview } = useConsole();
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const update = (patch: Partial<ProposalDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const activation = activationWindow(overview, draft);
  const preview = previewCall(draft, resolveGovernanceContracts(overview?.network), activation?.earliest ?? null);
  return (
    <>
      <PageHeader title="New proposal">
        Active validators can propose. Your own vote is cast as yes when the proposal opens.
      </PageHeader>
      <div className="create">
        <div>
          <TemplatePicker chosen={draft.template} onChoose={(template) => update({ template })} />
          <fieldset className="step">
            <legend>2. Details</legend>
            <ProposalFields draft={draft} activation={activation} onChange={update} />
          </fieldset>
        </div>
        <Review preview={preview} isPayout={draft.template === "validator_vote" && draft.voteType === "dao_payout"} />
      </div>
    </>
  );
}

function TemplatePicker({ chosen, onChoose }: { chosen: Template; onChoose: (template: Template) => void }) {
  return (
    <fieldset className="step">
      <legend>1. What should change?</legend>
      <div className="templates">
        {TEMPLATES.map(({ value, title, description }) => (
          <label key={value} className="template">
            <input type="radio" name="template" value={value} checked={chosen === value} onChange={() => onChoose(value)} />
            <strong>{title}</strong>
            <span>{description}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Review({ preview, isPayout }: { preview: CallPreview; isPayout: boolean }) {
  const { call, problem, notes } = useCheckedPreview(preview, isPayout);
  const simulation = useSimulation(call);
  const submission = useSubmission(call);
  const blocked = !call || simulation.running || submission.signing;
  return (
    <section className="proposal-review">
      <div className="section-title">
        <h2>3. Exact call to sign</h2>
        {call ? <CopyButton value={JSON.stringify(call)} label="Copy call" /> : null}
      </div>
      {call
        ? <pre>{JSON.stringify(call, null, 2)}</pre>
        : <p className="todo"><strong>Still to do</strong> {problem}</p>}
      {isPayout ? <div className="payout-notes"><PayoutNotes notes={notes} /><PayoutTiming /></div> : null}
      <div className="review-actions">
        <button type="button" className="button" onClick={simulation.run} disabled={blocked}>
          {simulation.running ? "Simulating…" : "Simulate"}
        </button>
        <button type="button" className="button primary" onClick={submission.submit} disabled={blocked}>
          Submit with wallet
        </button>
      </div>
      {simulation.outcome ? <SimulationNotice outcome={simulation.outcome} /> : null}
      <SubmissionState {...submission} />
      <p className="hint">Your wallet signs and sends this call. The console never holds keys.</p>
    </section>
  );
}

function SubmissionState({ signing, error }: { signing: boolean; error: unknown }) {
  if (signing) {
    return <p className="waiting-line" role="status">Approve the proposal in your wallet, then wait for its block.</p>;
  }
  return error ? <SendingProblem error={error} /> : null;
}

/** A payment is only offered for signing once its recipient is checked and can receive it. */
function useCheckedPreview(preview: CallPreview, isPayout: boolean): CallPreview & { notes: PayoutNote[] } {
  const notes = usePayoutNotes(isPayout ? payoutRequest(preview.call?.kwargs.arg) : null);
  if (!notes) return { call: null, problem: "Checking the recipient.", notes: [] };
  const refusal = notes.find(({ refused }) => refused);
  return refusal ? { call: null, problem: refusal.text, notes: [] } : { ...preview, notes };
}

type SimulationOutcome = { result: Record<string, unknown> } | { error: string };

/** Simulate the call. An outcome is only ever shown for the exact call, sender and network it ran for. */
function useSimulation(call: ProposalCall | null) {
  const { networkId, wallet } = useConsole();
  const [finished, setFinished] = useState<{ key: string; outcome: SimulationOutcome } | null>(null);
  const [running, setRunning] = useState(false);
  const body = { sender: wallet.account ?? "governance-web", ...call };
  const key = JSON.stringify([networkId, body]);

  async function run() {
    setFinished(null);
    setRunning(true);
    const outcome = await simulate(networkId, body).then(
      (result) => ({ result }),
      (error: unknown) => ({ error: messageOf(error, "simulation failed") }),
    );
    setFinished({ key, outcome });
    setRunning(false);
  }
  return { run, running, outcome: finished?.key === key ? finished.outcome : null };
}

async function sendProposal({ wallet, overview }: ConsoleSession, intent: ProposalCall) {
  if (!wallet.wallet || !wallet.account) throw new Error("Connect a wallet first.");
  const chainId = resolveSigningChainId(wallet.chainId, overview?.chain.chainId);
  return sendGovernanceCall(wallet.wallet, { chainId, expectedSender: wallet.account, ...intent });
}

function useSubmission(call: ProposalCall | null) {
  const session = useConsole();
  const { networkId, wallet, overview } = session;
  const refresh = useRefreshProposals();
  const { push } = useToasts();
  const [signing, setSigning] = useState(false);
  const [failure, setFailure] = useState<{ scope: string; error: unknown } | null>(null);
  const scope = JSON.stringify([networkId, overview?.chain.chainId, wallet.account, wallet.chainId, call]);
  // Approval can arrive after the author has started another draft or left the page.
  const current = useRef<string | null>(null);
  useLayoutEffect(() => {
    current.current = scope;
    return () => { current.current = null; };
  }, [scope]);

  async function submit() {
    if (!call) return;
    setFailure(null);
    setSigning(true);
    try {
      const { txHash } = await sendProposal(session, call);
      push({ kind: "success", title: "Proposal submitted", message: `Transaction ${txHash ?? "confirmed"}` });
      void refresh();
      if (current.current === scope) navigate({ view: "proposals" });
    } catch (caught) {
      setFailure({ scope, error: caught });
    } finally {
      setSigning(false);
    }
  }
  return { submit, signing, error: failure?.scope === scope ? failure.error : null };
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function SimulationNotice({ outcome }: { outcome: SimulationOutcome }) {
  if ("error" in outcome) {
    return <div className="notice error" role="status"><strong>Simulation failed</strong><p>{outcome.error}</p></div>;
  }
  const { chi_used: chiUsed } = outcome.result;
  return (
    <div className="notice success" role="status">
      <strong className="verdict"><Check size={18} className="pop" /> Simulation passed</strong>
      {typeof chiUsed === "number" ? <p>It would use {formatAmount(chiUsed)} chi.</p> : null}
      <details>
        <summary>Full result</summary>
        <pre>{JSON.stringify(outcome.result, null, 2)}</pre>
      </details>
    </div>
  );
}
