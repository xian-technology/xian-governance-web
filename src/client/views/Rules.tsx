import { useQuery } from "@tanstack/react-query";
import { Lock } from "lucide-react";

import { amountValue, isRecord } from "../../shared/format";
import type { NetworkPolicy } from "../../shared/types";
import { getPolicy } from "../api";
import { Empty, Fact, Facts, Loading, PageHeader, Section } from "../components";
import { useConsole } from "../console";
import { formatAmount, policyLabel, typeLabel } from "../present";

export function Rules() {
  const { networkId, networkName } = useConsole();
  const { data, error } = useQuery({ queryKey: ["policy", networkId], queryFn: () => getPolicy(networkId) });
  return (
    <>
      <PageHeader title="Rules">
        How decisions are made on {networkName}. Changing any of these takes a proposal.
      </PageHeader>
      {error ? <div className="notice error" role="alert">The rules could not be loaded. {error.message}</div> : null}
      {!data && !error ? <Loading label="Loading rules" rows={6} /> : null}
      {data ? <Policy policy={data} /> : null}
    </>
  );
}

function Policy({ policy }: { policy: NetworkPolicy }) {
  return (
    <>
      <div className="fact-columns">
        <Passing policy={policy} />
        <Delays governance={policy.governance} />
      </div>
      <ValidatorSet membership={policy.membership} />
      <VoteTypes types={policy.voteTypes} recovery={policy.recoveryVoteTypes} />
    </>
  );
}

type Weight = number | string | null;

function threshold(numerator: Weight, denominator: Weight): string {
  return numerator == null || denominator == null ? "—" : `${numerator}/${denominator} of voting weight`;
}

function quantity(value: Weight, unit: string): string {
  return value == null ? "—" : `${formatAmount(value)} ${unit}`;
}

function Passing({ policy: { governance, registrationFee } }: { policy: NetworkPolicy }) {
  return (
    <Section title="Passing a proposal">
      <Facts>
        <Fact label="Approval">
          {threshold(governance.approvalThresholdNumerator, governance.approvalThresholdDenominator)}
        </Fact>
        <Fact label="Emergency approval">
          {threshold(governance.emergencyThresholdNumerator, governance.emergencyThresholdDenominator)}
        </Fact>
        <Fact label="Voting period">{quantity(governance.proposalExpiryDays, "days")}</Fact>
        <Fact label="Registration fee">{formatAmount(registrationFee)}</Fact>
      </Facts>
    </Section>
  );
}

function Delays({ governance }: { governance: NetworkPolicy["governance"] }) {
  return (
    <Section title="Shortest delay before activation">
      <Facts>
        <Fact label="State patch">{quantity(governance.minPatchDelayBlocks, "blocks")}</Fact>
        <Fact label="Emergency patch">{quantity(governance.emergencyPatchDelayBlocks, "blocks")}</Fact>
        <Fact label="Protocol upgrade">{quantity(governance.minUpgradeDelayBlocks, "blocks")}</Fact>
        <Fact label="Emergency upgrade">{quantity(governance.emergencyUpgradeDelayBlocks, "blocks")}</Fact>
      </Facts>
    </Section>
  );
}

function policyValue(value: unknown): string {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  const amount = amountValue(value);
  if (amount !== null) return /^-?[\d.]+$/.test(String(amount)) ? formatAmount(amount) : String(amount);
  return isRecord(value) || Array.isArray(value) ? JSON.stringify(value) : "—";
}

function ValidatorSet({ membership }: { membership: NetworkPolicy["membership"] }) {
  const entries = Object.entries(membership ?? {});
  return (
    <Section title="Validator set">
      {entries.length === 0 ? <Empty>The validator policy is unavailable.</Empty> : (
        <Facts layout="columns">
          {entries.map(([key, value]) => (
            <Fact key={key} label={policyLabel(key)}>{policyValue(value)}</Fact>
          ))}
        </Facts>
      )}
    </Section>
  );
}

function VoteTypes({ types, recovery }: { types: string[]; recovery: string[] }) {
  return (
    <Section title="What validators can vote on" aside={<span>{types.length} vote types</span>}>
      {recovery.length > 0 ? (
        <p className="section-note">
          {recovery.length} recovery vote types are immutable. A proposal can change the others but can never remove these.
        </p>
      ) : null}
      <ul className="vote-types">
        {types.map((type) => (
          <li key={type}>
            {typeLabel(type)}
            {recovery.includes(type) ? <Lock size={13} aria-label="Immutable recovery type" /> : null}
          </li>
        ))}
      </ul>
    </Section>
  );
}
