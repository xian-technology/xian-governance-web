import { ArrowLeft } from "lucide-react";

import { positiveAmount } from "../../shared/format";
import type { ValidatorRecord } from "../../shared/types";
import { Empty, Fact, Facts, formatDateTime, Loading, PageHeader, Section } from "../components";
import { useValidators } from "../console";
import { Link } from "../Link";
import { formatAmount, formatBps } from "../present";
import { validatorNextStep } from "../validatorLifecycle";
import { unbondUnlockPresentation } from "../validatorUnbonds";
import { validatorName, ValidatorStatus } from "./Validators";

export function ValidatorPage({ account }: { account: string }) {
  const { data, error } = useValidators();
  const validator = data && [...data.active, ...data.candidates, ...data.inactive]
    .find((record) => record.account === account);
  return (
    <article>
      <Link to={{ view: "validators" }} className="back"><ArrowLeft size={16} /> Validators</Link>
      {error ? (
        <div className="notice error" role="alert">
          Validator list unavailable. {validator ? "Showing the previously loaded record." : ""}
        </div>
      ) : null}
      {validator ? <ValidatorDetail validator={validator} /> : null}
      {data && !validator ? <Empty>No validator is registered for this account.</Empty> : null}
      {!data && !error ? <Loading label="Loading validator" rows={6} /> : null}
    </article>
  );
}

const date = (value: string | null | undefined) => formatDateTime(value) ?? "—";
const yesNo = (value: boolean | undefined) => (value ? "Yes" : "No");

function ValidatorDetail({ validator }: { validator: ValidatorRecord }) {
  return (
    <>
      <PageHeader title={validatorName(validator)} action={<ValidatorStatus validator={validator} />} />
      <div className={validator.jailed ? "notice error" : "notice"}>
        <strong>Operator next step</strong>
        <p>{validatorNextStep(validator)}</p>
      </div>
      <div className="fact-columns">
        <Stake validator={validator} />
        <Selection validator={validator} />
        <SafetyRecord validator={validator} />
        <Lifecycle validator={validator} />
      </div>
      <Identity validator={validator} />
    </>
  );
}

function Stake({ validator }: { validator: ValidatorRecord }) {
  return (
    <Section title="Stake">
      <Facts>
        <Fact label="Total bond">{formatAmount(validator.totalBond)}</Fact>
        <Fact label="Self bond">{formatAmount(validator.selfBond)}</Fact>
        <Fact label="Delegated">{formatAmount(validator.totalDelegated)}</Fact>
        <Fact label="Delegators">{formatAmount(validator.delegatorCount)}</Fact>
        {positiveAmount(validator.lockedBonus) ? (
          <Fact label="Locked bonus">
            {formatAmount(validator.lockedBonus)} until {date(validator.lockedBonusUntil)}
          </Fact>
        ) : null}
        <Fact label="Commission">{formatBps(validator.commissionBps)}</Fact>
        <Fact label="Pending unbonds">{formatAmount(validator.pendingUnbondCount ?? 0)}</Fact>
        <Fact label="Pending unbond total">{formatAmount(validator.pendingUnbondTotal ?? 0)}</Fact>
        <Fact label="Next unbond unlock">{unbondUnlockPresentation(validator).label}</Fact>
      </Facts>
    </Section>
  );
}

function Selection({ validator }: { validator: ValidatorRecord }) {
  return (
    <Section title="Selection">
      <Facts>
        <Fact label="In the active set">{yesNo(validator.active)}</Fact>
        <Fact label="Voting weight">{formatAmount(validator.power)}</Fact>
        <Fact label="Requested weight">{formatAmount(validator.requestedPower)}</Fact>
        <Fact label="Eligible at last rebalance">{yesNo(validator.selectionEligibleAtLastRebalance)}</Fact>
        <Fact label="Last rebalance epoch">{formatAmount(validator.lastRebalanceEpoch)}</Fact>
        <Fact label="Eligible from epoch">{formatAmount(validator.eligibleAtEpoch)}</Fact>
      </Facts>
    </Section>
  );
}

function SafetyRecord({ validator }: { validator: ValidatorRecord }) {
  const { lastEvidenceId, lastEvidenceType } = validator;
  return (
    <Section title="Safety record">
      <Facts>
        {validator.jailed ? <Fact label="Jail reason">{validator.jailReason ?? "—"}</Fact> : null}
        <Fact label="Last jailed">{date(validator.lastJailedAt)}</Fact>
        <Fact label="Last unjailed">{date(validator.lastUnjailedAt)}</Fact>
        <Fact label="Total slashed">{formatAmount(validator.totalSlashed ?? 0)}</Fact>
        <Fact label="Last slash">{date(validator.lastSlashedAt)}</Fact>
        <Fact label="Last evidence" copy={lastEvidenceId}>
          {lastEvidenceId ? `${lastEvidenceType ?? "unknown"} / ${lastEvidenceId}` : "—"}
        </Fact>
        <Fact label="Evidence height">{formatAmount(validator.lastEvidenceHeight)}</Fact>
        <Fact label="Evidence observed">{date(validator.lastEvidenceAt)}</Fact>
      </Facts>
    </Section>
  );
}

function Lifecycle({ validator }: { validator: ValidatorRecord }) {
  return (
    <Section title="Lifecycle">
      <Facts>
        <Fact label="Registered">{date(validator.registeredAt)}</Fact>
        <Fact label="Joined">{date(validator.joinedAt)}</Fact>
        <Fact label="Pending leave">{date(validator.pendingLeaveAt)}</Fact>
        <Fact label="Left">{date(validator.leftAt)}</Fact>
      </Facts>
    </Section>
  );
}

function Identity({ validator }: { validator: ValidatorRecord }) {
  const { account, rewardKey, networkEndpoint, metadataUri } = validator;
  return (
    <Section title="Identity">
      <Facts layout="wide">
        <Fact label="Account" copy={account}><code>{account}</code></Fact>
        <Fact label="Reward key" copy={rewardKey}><code>{rewardKey ?? "Not set"}</code></Fact>
        <Fact label="Endpoint" copy={networkEndpoint}><code>{networkEndpoint ?? "Not set"}</code></Fact>
        <Fact label="Metadata URI" copy={metadataUri}><code>{metadataUri ?? "Not set"}</code></Fact>
      </Facts>
    </Section>
  );
}
