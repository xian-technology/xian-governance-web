import { useState } from "react";

import { percent } from "../../shared/format";
import type { ValidatorRecord } from "../../shared/types";
import { Empty, Loading, PageHeader, Section, shortHash, Status } from "../components";
import { useConsole, useValidators } from "../console";
import { Link } from "../Link";
import { formatAmount, humanize } from "../present";
import { ATTENTION_FACETS, validatorAttention, validatorNextStep, type AttentionFacet } from "../validatorLifecycle";
import { Toggle } from "./Proposals";

export function Validators() {
  const { data, error } = useValidators();
  return (
    <>
      <PageHeader title="Validators">Who runs the network, who is waiting to join, and who has left.</PageHeader>
      {error ? (
        <div className="notice error" role="alert">
          Validator list unavailable. {data
            ? "Showing previously loaded records."
            : "The node could not provide a complete registry."}
        </div>
      ) : null}
      {data ? <Registry {...data} /> : null}
      {!data && !error ? <Loading label="Loading validators" rows={8} /> : null}
    </>
  );
}

function Registry({
  active,
  candidates,
  inactive
}: {
  active: ValidatorRecord[];
  candidates: ValidatorRecord[];
  inactive: ValidatorRecord[];
}) {
  const [facet, setFacet] = useState<AttentionFacet | null>(null);
  const all = [...active, ...candidates, ...inactive];
  const matching = (group: ValidatorRecord[]) => (facet ? group.filter(facet.matches) : group);
  return (
    <>
      <OwnValidator validators={all} />
      <div className="toggles" role="group" aria-label="Show only">
        {ATTENTION_FACETS.map((option) => (
          <Toggle key={option.id} on={facet?.id === option.id} onToggle={(on) => setFacet(on ? option : null)}>
            {option.label} <span className="count">{all.filter(option.matches).length}</span>
          </Toggle>
        ))}
      </div>
      <Group title="Active" validators={matching(active)} empty="No active validators" facet={facet} />
      <Group title="Candidates" validators={matching(candidates)} empty="No candidates" facet={facet} />
      <Group title="Exited" validators={matching(inactive)} empty="No exited validators" facet={facet} />
    </>
  );
}

function OwnValidator({ validators }: { validators: ValidatorRecord[] }) {
  const { wallet } = useConsole();
  const own = validators.find(({ account }) => account === wallet.account);
  if (!own) return null;
  return (
    <div className="notice">
      <strong>
        Your validator: <Link to={{ view: "validator", account: own.account }}>{validatorName(own)}</Link>
      </strong>
      <p>{validatorNextStep(own)}</p>
    </div>
  );
}

function Group({
  title,
  validators,
  empty,
  facet
}: {
  title: string;
  validators: ValidatorRecord[];
  empty: string;
  facet: AttentionFacet | null;
}) {
  const { overview } = useConsole();
  return (
    <Section title={title} aside={<span>{validators.length}</span>}>
      {validators.length === 0 ? <Empty>{empty}{facet ? " match this filter" : ""}.</Empty> : (
        <table className="ledger validators">
          <thead>
            <tr>
              <th>Validator</th><th>Voting weight</th><th className="number bond">Total bond</th><th>Attention</th>
            </tr>
          </thead>
          <tbody>
            {validators.map((validator) => (
              <ValidatorRow key={validator.account} validator={validator} total={overview?.totalVotingWeight ?? 0} />
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}

function ValidatorRow({ validator, total }: { validator: ValidatorRecord; total: number | string }) {
  const attention = validatorAttention(validator);
  return (
    <tr>
      <td>
        <Link to={{ view: "validator", account: validator.account }} className="row-link">{validatorName(validator)}</Link>
        <code>{shortHash(validator.account, 6)}</code>
      </td>
      <td>{validator.active ? <WeightShare power={validator.power} total={total} /> : <ValidatorStatus validator={validator} />}</td>
      <td className="number bond">{formatAmount(validator.totalBond)}</td>
      <td>{attention ? <span className={validator.jailed ? "flag" : "note"}>{attention}</span> : <span className="none">None</span>}</td>
    </tr>
  );
}

function WeightShare({ power, total }: { power: number | string; total: number | string }) {
  const share = percent(power, total);
  return (
    <span className="weight-share">
      <span className="weight-bar"><span style={{ width: `${share}%` }} /></span>
      {formatAmount(power)}
      <small>{share.toFixed(1)}%</small>
    </span>
  );
}

export function ValidatorStatus({ validator }: { validator: ValidatorRecord }) {
  const status = validator.jailed ? "jailed" : validator.status ?? "unknown";
  return <Status status={status}>{humanize(status)}</Status>;
}

export function validatorName({ moniker, account }: ValidatorRecord): string {
  return moniker || shortHash(account, 8)!;
}
