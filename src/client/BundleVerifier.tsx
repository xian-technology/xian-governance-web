import { Check, X } from "lucide-react";
import { useState } from "react";

import { computeStatePatchBundleHash, parseStatePatchBundle } from "../shared/statePatchHash";
import { Section } from "./components";

type Verdict = { hash: string } | { error: string } | null;

function hashBundle(text: string): Verdict {
  if (!text.trim()) return null;
  try {
    return { hash: computeStatePatchBundleHash(parseStatePatchBundle(text)) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "invalid bundle" };
  }
}

/** Hash a pasted bundle in the browser, and compare it with an approved patch. */
export function BundleVerifier({ expectedHash }: { expectedHash: string | null }) {
  const [verdict, setVerdict] = useState<Verdict>(null);
  return (
    <Section title="Verify a bundle">
      <p className="section-note">
        {expectedHash
          ? "Paste your copy of the bundle to check that it is the one validators approved."
          : "Paste a bundle to compute its hash. Open a patch above to compare against its approved hash."}
        {" "}Nothing leaves your browser.
      </p>
      <textarea
        aria-label="State patch bundle JSON"
        placeholder='{"version": 1, "patch_id": "…", "activation_height": …, "changes": […]}'
        onChange={(event) => setVerdict(hashBundle(event.target.value))}
      />
      {verdict ? <VerdictNotice verdict={verdict} expectedHash={expectedHash} /> : null}
    </Section>
  );
}

function VerdictNotice({ verdict, expectedHash }: { verdict: NonNullable<Verdict>; expectedHash: string | null }) {
  if ("error" in verdict) return <div className="notice error" role="status">{verdict.error}</div>;
  if (!expectedHash) return <div className="notice" role="status">Bundle hash <code>{verdict.hash}</code></div>;
  const matches = verdict.hash === expectedHash;
  return (
    <div className={`notice ${matches ? "success" : "error"}`} role="status">
      <strong className="verdict">
        {matches ? <Check size={18} className="pop" /> : <X size={18} />}
        {matches ? "This is the approved bundle." : "This is not the approved bundle."}
      </strong>
      <code>{verdict.hash}</code>
    </div>
  );
}
