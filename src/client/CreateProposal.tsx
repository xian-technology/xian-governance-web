import { parseContractJson } from "@xian-tech/client";
import { useMemo, useState } from "react";

import { simulate } from "./api";
import { CopyButton } from "./components";
import {
  ChainMismatchError,
  resolveGovernanceContracts,
  resolveSigningChainId,
  sendGovernanceCall,
  type useXianWallet
} from "./wallet";
import { parseActivationHeight, parseJsonObject } from "./proposalInputs";
import { parseComponents, parseProtocol } from "./protocolProposal";
import {
  buildValidatorArg,
  getVoteTypeSpec,
  VOTE_TYPE_SPECS,
  type FieldSpec,
  type VoteTypeSpec
} from "./validatorVote";
import {
  computeStatePatchBundleHash,
  parseStatePatchBundle
} from "../shared/statePatchHash";
import type { GovernanceOverview } from "../shared/types";

type Template = "contract_call" | "state_patch" | "protocol_upgrade" | "protocol_cancel" | "validator_vote";

interface CallIntent {
  contract: string;
  function: string;
  kwargs: Record<string, unknown>;
}

type SimulationOutcome = { result: string } | { error: string };

interface HashedBundle {
  source: string;
  hash: string;
  patchId: string;
  activationHeight: string;
}

export function CreateProposal({
  networkId,
  overview,
  wallet,
  onSubmitted
}: {
  networkId: string;
  overview?: GovernanceOverview;
  wallet: ReturnType<typeof useXianWallet>;
  onSubmitted: () => void;
}) {
  const chainId = overview?.chain.chainId ?? wallet.chainId;
  const contracts = resolveGovernanceContracts(overview?.network);
  const [template, setTemplate] = useState<Template>("contract_call");

  // contract_call
  const [targetContract, setTargetContract] = useState("");
  const [targetFunction, setTargetFunction] = useState("");
  const [summary, setSummary] = useState("");
  const [kwargsJson, setKwargsJson] = useState("{}");

  // state_patch and protocol_upgrade
  const [activationHeight, setActivationHeight] = useState("");
  const [uri, setUri] = useState("");
  const [emergency, setEmergency] = useState(false);

  // protocol_upgrade and protocol_cancel
  const [protocol, setProtocol] = useState("");
  const [componentsJson, setComponentsJson] = useState("");

  // state_patch
  const [patchId, setPatchId] = useState("");
  const [bundleHash, setBundleHash] = useState("");
  const [bundleJson, setBundleJson] = useState("");
  const [hashedBundle, setHashedBundle] = useState<HashedBundle | null>(null);

  // validator_vote
  const [voteType, setVoteType] = useState(VOTE_TYPE_SPECS[0]!.value);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [rawArgJson, setRawArgJson] = useState("");

  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [simulation, setSimulation] = useState<{ key: string; outcome: SimulationOutcome } | null>(null);
  const [busy, setBusy] = useState(false);

  const voteSpec = useMemo(() => getVoteTypeSpec(voteType), [voteType]);

  const latestHeight = overview?.chain.latestHeight ?? null;
  const nextHeight = latestHeight == null ? null : BigInt(latestHeight) + 1n;
  const minDelay = activationDelay(overview?.governance, template, emergency);
  const minActivationHeight =
    nextHeight != null && minDelay != null ? nextHeight + BigInt(minDelay) : null;

  function buildIntent(): CallIntent {
    if (template === "contract_call") {
      if (!targetContract.trim()) throw new Error("Target contract is required");
      if (!targetFunction.trim()) throw new Error("Target function is required");
      return {
        contract: contracts.governanceContract,
        function: "propose_contract_call",
        kwargs: {
          target_contract: targetContract.trim(),
          target_function: targetFunction.trim(),
          kwargs: parseJsonObject(kwargsJson, "Kwargs"),
          summary
        }
      };
    }
    if (template === "state_patch") {
      const id = patchId.trim();
      const hash = bundleHash.trim();
      requireCurrentBundle(bundleJson, hash, hashedBundle);
      if (!id) throw new Error("Patch id is required");
      if (!hash) throw new Error("Bundle hash is required");
      const height = parseActivationHeight(activationHeight, minActivationHeight);
      if (!matchesBundleIdentity(hashedBundle, hash, id, height)) {
        throw new Error("Patch id and activation height must match the bundle used to compute this hash.");
      }
      return {
        contract: contracts.governanceContract,
        function: "propose_state_patch",
        kwargs: {
          patch_id: id,
          bundle_hash: hash,
          activation_height: parseContractJson(height.toString()),
          summary,
          uri,
          emergency
        }
      };
    }
    if (template === "protocol_upgrade") {
      return {
        contract: contracts.governanceContract,
        function: "propose_protocol_upgrade",
        kwargs: {
          protocol: parseProtocol(protocol),
          components: parseComponents(componentsJson),
          activation_height: parseContractJson(
            parseActivationHeight(activationHeight, minActivationHeight).toString()
          ),
          summary,
          uri,
          emergency
        }
      };
    }
    if (template === "protocol_cancel") {
      return {
        contract: contracts.governanceContract,
        function: "propose_protocol_cancel",
        kwargs: { protocol: parseProtocol(protocol), summary, emergency }
      };
    }
    if (!voteSpec) throw new Error("Unknown vote type");
    const arg = buildValidatorArg(voteSpec, fieldValues, rawArgJson);
    return {
      contract: contracts.membershipContract,
      function: "propose_vote",
      kwargs: { type_of_vote: voteSpec.value, arg }
    };
  }

  const preview = useMemo(() => {
    try {
      return { intent: buildIntent(), error: null as string | null };
    } catch (caught) {
      return {
        intent: null,
        error: caught instanceof Error ? caught.message : "invalid input"
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    template,
    targetContract,
    targetFunction,
    summary,
    kwargsJson,
    patchId,
    bundleHash,
    bundleJson,
    hashedBundle,
    activationHeight,
    uri,
    emergency,
    protocol,
    componentsJson,
    voteType,
    fieldValues,
    rawArgJson,
    minActivationHeight,
    contracts.governanceContract,
    contracts.membershipContract
  ]);

  const simulationBody = preview.intent && { sender: wallet.account ?? "governance-web", ...preview.intent };
  const simulationKey = simulationBody && JSON.stringify([networkId, simulationBody]);
  const currentSimulation = simulation?.key === simulationKey ? simulation.outcome : null;

  async function runSimulation() {
    if (!simulationBody || !simulationKey) return;
    setError(null);
    setSimulation(null);
    setStatus(null);
    setBusy(true);
    try {
      const result = await simulate(networkId, simulationBody);
      setSimulation({ key: simulationKey, outcome: { result: JSON.stringify(result, null, 2) } });
    } catch (caught) {
      const error = caught instanceof Error ? caught.message : "simulation failed";
      setSimulation({ key: simulationKey, outcome: { error } });
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!preview.intent) return;
    setError(null);
    setStatus(null);
    try {
      if (!wallet.wallet || !wallet.account) {
        throw new Error("connect wallet first");
      }
      const signingChainId = resolveSigningChainId(wallet.chainId, overview?.chain.chainId);
      setBusy(true);
      setStatus("Waiting for wallet approval…");
      const result = await sendGovernanceCall(wallet.wallet, {
        chainId: signingChainId,
        expectedSender: wallet.account,
        ...preview.intent
      });
      setStatus(`Submitted ${result.txHash ?? "transaction"}`);
      onSubmitted();
    } catch (caught) {
      setStatus(null);
      setError(
        caught instanceof ChainMismatchError
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : "proposal submission failed",
      );
    } finally {
      setBusy(false);
    }
  }

  function setField(name: string, value: string) {
    setFieldValues((current) => ({ ...current, [name]: value }));
  }

  function selectVoteType(value: string) {
    setVoteType(value);
    setFieldValues({});
    setRawArgJson(getVoteTypeSpec(value)?.rawPlaceholder ?? "");
  }

  const summaryField = (
    <label className="wide">
      Summary
      <input value={summary} onChange={(e) => setSummary(e.target.value)} />
    </label>
  );
  const emergencyField = (
    <label className="checkbox-line">
      <input
        type="checkbox"
        checked={emergency}
        onChange={(e) => setEmergency(e.target.checked)}
      />
      Emergency threshold
    </label>
  );
  const scheduleFields = (
    <>
      <label>
        Activation height
        <input value={activationHeight} onChange={(e) => setActivationHeight(e.target.value)} />
      </label>
      <label>
        URI
        <input value={uri} onChange={(e) => setUri(e.target.value)} />
      </label>
      {summaryField}
      {emergencyField}
      {minActivationHeight != null ? (
        <div className="effect-note wide">
          Earliest activation height: {minActivationHeight} (next block {nextHeight} + min delay{" "}
          {minDelay}).
        </div>
      ) : null}
    </>
  );

  return (
    <section className="panel create-panel">
      <div className="panel-title">
        <h2>Create Proposal</h2>
        <span>{chainId ?? "unknown chain"}</span>
      </div>

      <div className="template-grid">
        <TemplateCard
          active={template === "contract_call"}
          title="Protocol Contract Call"
          contract={contracts.governanceContract}
          fn="propose_contract_call"
          onClick={() => setTemplate("contract_call")}
        />
        <TemplateCard
          active={template === "state_patch"}
          title="Protocol State Patch"
          contract={contracts.governanceContract}
          fn="propose_state_patch"
          onClick={() => setTemplate("state_patch")}
        />
        <TemplateCard
          active={template === "protocol_upgrade"}
          title="Protocol Upgrade"
          contract={contracts.governanceContract}
          fn="propose_protocol_upgrade"
          onClick={() => setTemplate("protocol_upgrade")}
        />
        <TemplateCard
          active={template === "protocol_cancel"}
          title="Protocol Cancellation"
          contract={contracts.governanceContract}
          fn="propose_protocol_cancel"
          onClick={() => setTemplate("protocol_cancel")}
        />
        <TemplateCard
          active={template === "validator_vote"}
          title="Validator Governance"
          contract={contracts.membershipContract}
          fn="propose_vote"
          onClick={() => setTemplate("validator_vote")}
        />
      </div>

      {template === "contract_call" ? (
        <div className="form-grid">
          <label>
            Target contract
            <input value={targetContract} onChange={(e) => setTargetContract(e.target.value)} />
          </label>
          <label>
            Target function
            <input value={targetFunction} onChange={(e) => setTargetFunction(e.target.value)} />
          </label>
          {summaryField}
          <label className="wide">
            Kwargs JSON
            <textarea value={kwargsJson} onChange={(e) => setKwargsJson(e.target.value)} />
          </label>
          <div className="effect-note wide">Executes immediately on approval.</div>
        </div>
      ) : null}

      {template === "state_patch" ? (
        <div className="form-grid">
          <label>
            Patch id
            <input value={patchId} onChange={(e) => setPatchId(e.target.value)} />
          </label>
          <label>
            Bundle hash
            <input value={bundleHash} onChange={(e) => setBundleHash(e.target.value)} />
          </label>
          {scheduleFields}
          <label className="wide">
            Compute hash from bundle JSON (optional)
            <textarea
              className="json-input"
              placeholder="Paste a state patch bundle JSON to compute its hash"
              value={bundleJson}
              onChange={(e) => setBundleJson(e.target.value)}
            />
          </label>
          <div className="action-row wide">
            <button
              type="button"
              className="ghost"
              disabled={!bundleJson.trim()}
              onClick={() => {
                try {
                  const bundle = parseStatePatchBundle(bundleJson);
                  const hash = computeStatePatchBundleHash(bundle);
                  const height = String(bundle.activation_height);
                  setHashedBundle({ source: bundleJson, hash, patchId: bundle.patch_id, activationHeight: height });
                  setBundleHash(hash);
                  setPatchId(bundle.patch_id);
                  setActivationHeight(height);
                  setError(null);
                } catch (caught) {
                  setError(caught instanceof Error ? caught.message : "invalid bundle");
                }
              }}
            >
              Compute &amp; use bundle hash
            </button>
          </div>
        </div>
      ) : null}

      {template === "protocol_upgrade" || template === "protocol_cancel" ? (
        <div className="form-grid">
          <label>
            Protocol number
            <input value={protocol} onChange={(e) => setProtocol(e.target.value)} />
          </label>
          {template === "protocol_upgrade" ? (
            <>
              {scheduleFields}
              <label className="wide">
                Components JSON (from the approved release)
                <textarea
                  className="json-input"
                  placeholder='{"execution_revision": "…", "gas_schedule": "…", …}'
                  value={componentsJson}
                  onChange={(e) => setComponentsJson(e.target.value)}
                />
              </label>
              <div className="effect-note danger-note wide">
                Validators without a release that supports this protocol stop at the activation height.
              </div>
            </>
          ) : (
            <>
              {summaryField}
              {emergencyField}
              <div className="effect-note wide">
                The node refuses a cancellation approved after the upgrade&apos;s cancel cutoff.
              </div>
            </>
          )}
        </div>
      ) : null}

      {template === "validator_vote" ? (
        <div className="form-grid">
          <label className="wide">
            Vote type
            <select value={voteType} onChange={(e) => selectVoteType(e.target.value)}>
              {VOTE_TYPE_SPECS.map((spec) => (
                <option key={spec.value} value={spec.value}>
                  {spec.label}
                </option>
              ))}
            </select>
          </label>
          {voteSpec ? <ValidatorVoteFields spec={voteSpec} /> : null}
          {voteSpec?.shape === "account" || voteSpec?.shape === "scalar" ? (
            <ScalarField spec={voteSpec.scalar!} value={fieldValues[voteSpec.scalar!.name] ?? ""} onChange={setField} />
          ) : null}
          {voteSpec?.shape === "fields"
            ? voteSpec.fields!.map((field) => (
                <TypedField
                  key={field.name}
                  field={field}
                  value={fieldValues[field.name] ?? ""}
                  onChange={setField}
                />
              ))
            : null}
          {voteSpec?.shape === "raw" ? (
            <label className="wide">
              Argument JSON
              <textarea
                value={rawArgJson}
                placeholder={voteSpec.rawPlaceholder}
                onChange={(e) => setRawArgJson(e.target.value)}
              />
            </label>
          ) : null}
          {voteSpec?.dangerous ? (
            <div className="effect-note danger-note wide">
              Changes the validator set, policy, or treasury on approval.
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="proposal-review">
        <div className="proposal-review-header">
          <h3>Exact call to sign</h3>
          {preview.intent ? (
            <CopyButton value={JSON.stringify(preview.intent)} label="Copy call" />
          ) : null}
        </div>
        {preview.error ? (
          <div className="notice error">{preview.error}</div>
        ) : (
          <pre>{JSON.stringify(preview.intent, null, 2)}</pre>
        )}

        <div className="action-row">
          <button type="button" className="ghost" onClick={runSimulation} disabled={busy || !preview.intent}>
            Simulate
          </button>
          <button type="button" className="primary" onClick={submit} disabled={busy || !preview.intent}>
            Submit with wallet
          </button>
        </div>

        {currentSimulation && "result" in currentSimulation ? (
          <div className="notice success">
            <div>
              <strong>Simulation ok</strong>
              <pre>{currentSimulation.result}</pre>
            </div>
          </div>
        ) : null}
        {currentSimulation && "error" in currentSimulation
          ? <div className="notice error">{currentSimulation.error}</div> : null}
        {status ? <div className="notice success">{status}</div> : null}
        {error ? <div className="notice error">{error}</div> : null}
        <div className="notice">
          Proposal creation signs through the injected wallet. The backend never submits
          transactions or handles private keys.
        </div>
      </div>
    </section>
  );
}

/** The governance delay, in blocks, for the kind of change being scheduled. */
function activationDelay(
  governance: GovernanceOverview["governance"] | undefined,
  template: Template,
  emergency: boolean
) {
  if (template === "protocol_upgrade") {
    return (emergency ? governance?.emergencyUpgradeDelayBlocks : governance?.minUpgradeDelayBlocks) ?? null;
  }
  return (emergency ? governance?.emergencyPatchDelayBlocks : governance?.minPatchDelayBlocks) ?? null;
}

function requireCurrentBundle(source: string, hash: string, bundle: HashedBundle | null): void {
  if (source.trim() && (bundle?.source !== source || bundle.hash !== hash)) {
    throw new Error("Compute the hash for the current bundle or clear the JSON to enter a hash manually.");
  }
}

function matchesBundleIdentity(bundle: HashedBundle | null, hash: string, patchId: string, height: bigint): boolean {
  return bundle?.hash !== hash || (bundle.patchId === patchId && bundle.activationHeight === height.toString());
}

function ValidatorVoteFields({ spec }: { spec: VoteTypeSpec }) {
  return <div className="effect-note wide">{spec.description}</div>;
}

function ScalarField({
  spec,
  value,
  onChange
}: {
  spec: FieldSpec;
  value: string;
  onChange: (name: string, value: string) => void;
}) {
  return <TypedField field={spec} value={value} onChange={onChange} />;
}

function TypedField({
  field,
  value,
  onChange
}: {
  field: FieldSpec;
  value: string;
  onChange: (name: string, value: string) => void;
}) {
  if (field.kind === "bool") {
    return (
      <label>
        {field.label}
        <select value={value} onChange={(e) => onChange(field.name, e.target.value)}>
          <option value="">(unset)</option>
          <option value="true">true</option>
          <option value="false">false</option>
        </select>
      </label>
    );
  }
  if (field.kind === "enum") {
    return (
      <label>
        {field.label}
        <select value={value} onChange={(e) => onChange(field.name, e.target.value)}>
          <option value="">(unset)</option>
          {(field.options ?? []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <label>
      {field.label}
      {field.required ? <span className="req"> *</span> : null}
      <input
        value={value}
        placeholder={field.hint}
        onChange={(e) => onChange(field.name, e.target.value)}
      />
    </label>
  );
}

function TemplateCard({
  active,
  title,
  contract,
  fn,
  onClick
}: {
  active: boolean;
  title: string;
  contract: string;
  fn: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className={active ? "template-card active" : "template-card"} onClick={onClick}>
      <strong>{title}</strong>
      <span>
        {contract}.{fn}
      </span>
    </button>
  );
}
