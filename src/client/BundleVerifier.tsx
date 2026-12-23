import { Check, X } from "lucide-react";
import { useState } from "react";

import { computeStatePatchBundleHash, parseStatePatchBundle } from "../shared/statePatchHash";
import { Section } from "./components";

export type BundleStage = "proposed" | "approved";
type Expected = { hash: string; stage: BundleStage };
type Verdict = { hash: string } | { error: string } | null;

function hashBundle(text: string): Verdict {
  if (!text.trim()) return null;
  try {
    return { hash: computeStatePatchBundleHash(parseStatePatchBundle(text)) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "invalid bundle" };
  }
}

const CLAIM: Record<BundleStage, string> = {
  proposed: "that was proposed",
  approved: "validators approved"
};

/** Hash a pasted bundle in the browser, and compare it with the bundle of a patch. */
export function BundleVerifier({ expected }: { expected?: Expected }) {
  const [verdict, setVerdict] = useState<Verdict>(null);
  return (
    <Section title="Verify a bundle">
      <p className="section-note">
        {expected
          ? `Paste your copy of the bundle to check that it is the one ${CLAIM[expected.stage]}.`
          : "Paste a bundle to compute its hash. Open a patch above to compare against its hash on chain."}
        {" "}Nothing leaves your browser.
      </p>
      <textarea
        aria-label="State patch bundle JSON"
        placeholder='{"version": 1, "patch_id": "…", "activation_height": …, "changes": […]}'
        onChange={(event) => setVerdict(hashBundle(event.target.value))}
      />
      {verdict ? <VerdictNotice verdict={verdict} expected={expected} /> : null}
    </Section>
  );
}

function VerdictNotice({ verdict, expected }: { verdict: NonNullable<Verdict>; expected?: Expected }) {
  if ("error" in verdict) return <div className="notice error" role="status">{verdict.error}</div>;
  if (!expected) return <div className="notice" role="status">Bundle hash <code>{verdict.hash}</code></div>;
  const matches = verdict.hash === expected.hash;
  return (
    <div className={`notice ${matches ? "success" : "error"}`} role="status">
      <strong className="verdict">
        {matches ? <Check size={18} className="pop" /> : <X size={18} />}
        This is {matches ? "" : "not "}the {expected.stage} bundle.
      </strong>
      <code>{verdict.hash}</code>
    </div>
  );
}
