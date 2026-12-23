import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";

import type { StatePatchRecord } from "../../shared/types";
import { getStatePatches } from "../api";
import { BundleVerifier, type BundleStage } from "../BundleVerifier";
import {
  Empty, Fact, Facts, formatDateTime, Loading, PageHeader, ReferenceLinks, Section, Status
} from "../components";
import { useConsole } from "../console";
import { Link } from "../Link";
import { formatAmount, humanize } from "../present";
import { proposalReference, proposalRoute } from "../ProposalRow";

function usePatches() {
  const { networkId } = useConsole();
  return useQuery({ queryKey: ["patches", networkId], queryFn: () => getStatePatches(networkId) });
}

export function Patches() {
  const { data, error } = usePatches();
  return (
    <>
      <PageHeader title="State patches">
        Corrections to stored chain state. Every validator needs the exact approved bundle before its activation block.
      </PageHeader>
      <PatchesError error={error} />
      {data ? <PatchTable patches={data.patches} /> : null}
      {!data && !error ? <Loading label="Loading state patches" /> : null}
      <BundleVerifier />
    </>
  );
}

function PatchesError({ error }: { error: Error | null }) {
  if (!error) return null;
  return <div className="notice error" role="alert">State patches could not be loaded. {error.message}</div>;
}

function PatchTable({ patches }: { patches: StatePatchRecord[] }) {
  if (patches.length === 0) return <Empty>No state patch has been proposed on this network.</Empty>;
  return (
    <table className="ledger">
      <thead><tr><th>Patch</th><th>Status</th><th>Activation</th></tr></thead>
      <tbody>
        {patches.map((patch) => (
          <tr key={patch.patchId}>
            <td>
              <Link to={{ view: "patch", patchId: patch.patchId }} className="row-link">
                {patch.summary || patch.patchId}
              </Link>
              {patch.summary ? <code>{patch.patchId}</code> : null}
            </td>
            <td><Status status={patch.status}>{humanize(patch.status)}</Status></td>
            <td><Activation patch={patch} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Activation({ patch }: { patch: StatePatchRecord }) {
  const height = useConsole().overview?.chain.latestHeight;
  if (patch.activationHeight == null) return "—";
  const wait = height == null ? 0n : BigInt(patch.activationHeight) - BigInt(height);
  return (
    <>
      Block {formatAmount(patch.activationHeight)}
      {wait > 0n ? <small> in {formatAmount(wait)} blocks</small> : null}
    </>
  );
}

export function PatchPage({ patchId }: { patchId: string }) {
  const { data, error } = usePatches();
  const patch = data?.patches.find((record) => record.patchId === patchId);
  return (
    <article>
      <Link to={{ view: "patches" }} className="back"><ArrowLeft size={16} /> State patches</Link>
      <PatchesError error={error} />
      {patch ? <PatchDetail patch={patch} /> : null}
      {data && !patch ? <Empty>No state patch has this id.</Empty> : null}
      {!data && !error ? <Loading label="Loading state patch" /> : null}
    </article>
  );
}

function PatchDetail({ patch }: { patch: StatePatchRecord }) {
  const proposal = { layer: "protocol", proposalId: patch.proposalId } as const;
  return (
    <>
      <PageHeader
        title={patch.summary || patch.patchId}
        action={<Status status={patch.status}>{humanize(patch.status)}</Status>}
      />
      <Facts layout="wide">
        <Fact label="Patch id" copy={patch.patchId}><code>{patch.patchId}</code></Fact>
        <Fact label="Decided by"><Link to={proposalRoute(proposal)}>{proposalReference(proposal)}</Link></Fact>
        <Fact label="Activation"><Activation patch={patch} /></Fact>
        <Fact label="Emergency">{patch.emergency ? "Yes" : "No"}</Fact>
        <Fact label="Approved">{formatDateTime(patch.approvedAt) ?? "—"}</Fact>
        <Fact label="Bundle hash" copy={patch.bundleHash}><code>{patch.bundleHash ?? "—"}</code></Fact>
        <Application patch={patch} />
      </Facts>
      <ReferenceLinks uri={patch.uri} summary={patch.summary} />
      {patch.bundleHash ? <BundleVerifier expected={{ hash: patch.bundleHash, stage: stageOf(patch) }} /> : null}
    </>
  );
}

/** Only a decided vote makes a bundle the approved one. */
function stageOf({ status }: StatePatchRecord): BundleStage {
  return status === "approved" || status === "applied" ? "approved" : "proposed";
}

/** Present only once the node has applied the patch. */
function Application({ patch }: { patch: StatePatchRecord }) {
  const { appliedAtNanos, appliedBlockHeight, appliedBlockHash, executionHash } = patch;
  return (
    <>
      {appliedAtNanos != null ? <Fact label="Applied at (ns)">{appliedAtNanos}</Fact> : null}
      {appliedBlockHeight != null ? <Fact label="Applied in block">{formatAmount(appliedBlockHeight)}</Fact> : null}
      {appliedBlockHash ? <Fact label="Applied block hash" copy={appliedBlockHash}><code>{appliedBlockHash}</code></Fact> : null}
      {executionHash ? <Fact label="Execution hash" copy={executionHash}><code>{executionHash}</code></Fact> : null}
    </>
  );
}
