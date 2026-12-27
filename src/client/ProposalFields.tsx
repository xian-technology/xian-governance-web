import { useState, type ReactNode } from "react";

import { NATIVE_TOKEN, tokenName } from "../shared/format";
import { useTreasury } from "./console";
import { adoptBundle, type ActivationWindow, type ProposalDraft, type Template } from "./proposalDraft";
import { getVoteTypeSpec, VOTE_TYPE_SPECS, type FieldSpec, type VoteTypeSpec } from "./validatorVote";

interface FieldsProps {
  draft: ProposalDraft;
  activation: ActivationWindow | null;
  onChange: (patch: Partial<ProposalDraft>) => void;
}

const FIELDS: Record<Template, (props: FieldsProps) => ReactNode> = {
  contract_call: ContractCallFields,
  state_patch: StatePatchFields,
  protocol_upgrade: ProtocolUpgradeFields,
  protocol_cancel: ProtocolCancelFields,
  validator_vote: ValidatorVoteFields
};

/** The inputs that the chosen kind of proposal needs. */
export function ProposalFields(props: FieldsProps) {
  const Fields = FIELDS[props.draft.template];
  return <div className="form-grid"><Fields {...props} /></div>;
}

function ContractCallFields({ draft, onChange }: FieldsProps) {
  return (
    <>
      <TextField label="Target contract" value={draft.targetContract} onChange={(targetContract) => onChange({ targetContract })} />
      <TextField label="Target function" value={draft.targetFunction} onChange={(targetFunction) => onChange({ targetFunction })} />
      <SummaryField draft={draft} onChange={onChange} />
      <JsonField label="Arguments (JSON)" value={draft.kwargsJson} onChange={(kwargsJson) => onChange({ kwargsJson })} />
      <p className="hint wide">Executes immediately on approval.</p>
    </>
  );
}

function StatePatchFields({ draft, activation, onChange }: FieldsProps) {
  const [problem, setProblem] = useState<string | null>(null);
  function computeHash() {
    try {
      onChange(adoptBundle(draft.bundleJson));
      setProblem(null);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "invalid bundle");
    }
  }
  return (
    <>
      <TextField label="Patch id" value={draft.patchId} onChange={(patchId) => onChange({ patchId })} />
      <TextField label="Bundle hash" value={draft.bundleHash} onChange={(bundleHash) => onChange({ bundleHash })} />
      <ScheduleFields draft={draft} activation={activation} onChange={onChange} />
      <JsonField
        label="Compute hash from bundle JSON (optional)"
        placeholder="Paste a state patch bundle JSON to compute its hash"
        value={draft.bundleJson}
        onChange={(bundleJson) => {
          onChange({ bundleJson });
          setProblem(null);
        }}
      />
      <div className="wide">
        <button type="button" className="button" disabled={!draft.bundleJson.trim()} onClick={computeHash}>
          Compute &amp; use bundle hash
        </button>
      </div>
      {problem ? <div className="notice error wide" role="alert">{problem}</div> : null}
    </>
  );
}

function ProtocolUpgradeFields({ draft, activation, onChange }: FieldsProps) {
  return (
    <>
      <ProtocolField draft={draft} onChange={onChange} />
      <ScheduleFields draft={draft} activation={activation} onChange={onChange} />
      <JsonField
        label="Components JSON (from the approved release)"
        placeholder='{"execution_revision": "…", "gas_schedule": "…", …}'
        value={draft.componentsJson}
        onChange={(componentsJson) => onChange({ componentsJson })}
      />
      <p className="hint warn wide">
        Validators without a release that supports this protocol stop at the activation height.
      </p>
    </>
  );
}

function ProtocolCancelFields({ draft, onChange }: FieldsProps) {
  return (
    <>
      <ProtocolField draft={draft} onChange={onChange} />
      <SummaryField draft={draft} onChange={onChange} />
      <EmergencyField draft={draft} onChange={onChange} />
      <p className="hint wide">The node refuses a cancellation approved after the upgrade’s cancel cutoff.</p>
    </>
  );
}

function ValidatorVoteFields({ draft, onChange }: FieldsProps) {
  const spec = getVoteTypeSpec(draft.voteType)!;
  function selectVoteType(voteType: string) {
    const fields = typedFields(getVoteTypeSpec(voteType)!);
    const fieldValues = Object.fromEntries(fields.map(({ name, initial = "" }) => [name, initial]));
    onChange({ voteType, fieldValues, rawArgJson: getVoteTypeSpec(voteType)?.rawPlaceholder ?? "" });
  }
  return (
    <>
      <label className="wide">
        Vote type
        <select value={draft.voteType} onChange={(event) => selectVoteType(event.target.value)}>
          {VOTE_TYPE_SPECS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <p className="hint wide">{spec.description}</p>
      {typedFields(spec).map((field) => (
        <TypedField
          key={field.name}
          field={field}
          value={draft.fieldValues[field.name] ?? ""}
          onChange={(value) => onChange({ fieldValues: { ...draft.fieldValues, [field.name]: value } })}
        />
      ))}
      {spec.shape === "raw" ? (
        <JsonField
          label="Argument JSON"
          placeholder={spec.rawPlaceholder}
          value={draft.rawArgJson}
          onChange={(rawArgJson) => onChange({ rawArgJson })}
        />
      ) : null}
      {spec.dangerous ? (
        <p className="hint warn wide">Changes the validator set or policy on approval.</p>
      ) : null}
    </>
  );
}

function typedFields(spec: VoteTypeSpec): FieldSpec[] {
  return spec.fields ?? (spec.scalar ? [spec.scalar] : []);
}

type SharedProps = Pick<FieldsProps, "draft" | "onChange">;

function ProtocolField({ draft, onChange }: SharedProps) {
  return <TextField label="Protocol number" value={draft.protocol} onChange={(protocol) => onChange({ protocol })} />;
}

function SummaryField({ draft, onChange }: SharedProps) {
  return <TextField label="Summary" wide value={draft.summary} onChange={(summary) => onChange({ summary })} />;
}

function EmergencyField({ draft, onChange }: SharedProps) {
  return (
    <label className="checkbox-line wide">
      <input
        type="checkbox"
        checked={draft.emergency}
        onChange={(event) => onChange({ emergency: event.target.checked })}
      />
      Emergency threshold
    </label>
  );
}

function ScheduleFields({ draft, activation, onChange }: FieldsProps) {
  return (
    <>
      <TextField
        label="Activation height"
        value={draft.activationHeight}
        onChange={(activationHeight) => onChange({ activationHeight })}
      />
      <TextField label="URI" wide value={draft.uri} onChange={(uri) => onChange({ uri })} />
      <SummaryField draft={draft} onChange={onChange} />
      <EmergencyField draft={draft} onChange={onChange} />
      {activation ? (
        <p className="hint wide">
          Earliest activation height: {String(activation.earliest)}. That is the next block,{" "}
          {String(activation.nextHeight)}, plus the minimum delay of {activation.minDelay} blocks.
        </p>
      ) : null}
    </>
  );
}

interface InputProps {
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

function TextField({ label, value, onChange, placeholder, wide = false, decimal = false }: InputProps & { wide?: boolean; decimal?: boolean }) {
  return (
    <label className={wide ? "wide" : undefined}>
      <span>{label}</span>
      <input value={value} inputMode={decimal ? "decimal" : undefined} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function JsonField({ label, value, onChange, placeholder }: InputProps) {
  return (
    <label className="wide">
      <span>{label}</span>
      <textarea value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

/** A choice of what the treasury holds, and a text field for a token that is not in the list. */
function TokenField({ label, value, onChange }: InputProps) {
  const holdings = useTreasury().data?.holdings ?? [];
  const [other, setOther] = useState(false);
  const tokens = [...new Set([NATIVE_TOKEN, ...holdings.map(({ token }) => token)])];
  function choose(token: string) {
    setOther(token === "");
    onChange(token);
  }
  return (
    <>
      <label>
        <span>{label}</span>
        <select value={other ? "" : value} onChange={(event) => choose(event.target.value)}>
          {tokens.map((token) => <option key={token} value={token}>{tokenName(token)}</option>)}
          <option value="">Another token</option>
        </select>
      </label>
      {other ? <TextField label="Contract of the token" value={value} onChange={onChange} placeholder="con_token" /> : null}
    </>
  );
}

const CHOICES: Partial<Record<FieldSpec["kind"], string[]>> = { bool: ["true", "false"] };

function TypedField({ field, value, onChange }: { field: FieldSpec; value: string; onChange: (value: string) => void }) {
  const label = <>{field.label}{field.required ? <span className="req"> *</span> : null}</>;
  if (field.kind === "token") return <TokenField label={label} value={value} onChange={onChange} />;
  const choices = field.options ?? CHOICES[field.kind];
  if (!choices) {
    const wide = ["text", "account", "recipient"].includes(field.kind);
    return <TextField label={label} value={value} onChange={onChange} placeholder={field.hint} wide={wide} decimal={field.kind === "amount"} />;
  }
  return (
    <label>
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">(unset)</option>
        {choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
      </select>
    </label>
  );
}
