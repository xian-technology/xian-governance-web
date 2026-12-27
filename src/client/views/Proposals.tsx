import { Search } from "lucide-react";
import type { Dispatch, ReactNode, SetStateAction } from "react";

import { PROPOSAL_STATUSES, type ProposalSummary } from "../../shared/types";
import { Empty, Loading, PageHeader, Section } from "../components";
import { useConsole, useProposals } from "../console";
import { Link } from "../Link";
import { waitingPayouts } from "../payouts";
import { PAYOUT_STATE_LABELS, statusLabel, typeLabel } from "../present";
import { byUrgency, DEFAULT_FILTERS, matchesFilters, type ProposalFilters } from "../proposalFilters";
import { ProposalList } from "../ProposalRow";
import { WaitingPayouts } from "../WaitingPayouts";

export function Proposals({
  filters,
  onFilter
}: {
  filters: ProposalFilters;
  onFilter: Dispatch<SetStateAction<ProposalFilters>>;
}) {
  const { data, error } = useProposals();
  const proposals = data?.proposals ?? [];
  const shown = proposals.filter((proposal) => matchesFilters(proposal, filters));
  return (
    <>
      <PageHeader
        title="Proposals"
        action={<Link to={{ view: "create" }} className="button primary page-new">New proposal</Link>}
      >
        Every change to the protocol and the validator set, open or decided.
      </PageHeader>
      <FilterBar filters={filters} proposals={proposals} onFilter={onFilter} />
      {data ? <Results shown={shown} total={proposals.length} onClear={() => onFilter(DEFAULT_FILTERS)} /> : null}
      {!data && !error ? <Loading label="Loading proposals" rows={6} /> : null}
      {error ? <div className="notice error" role="alert">Proposals could not be loaded. {error.message}</div> : null}
    </>
  );
}

function Results({ shown, total, onClear }: { shown: ProposalSummary[]; total: number; onClear: () => void }) {
  if (total === 0) return <Empty>No proposal has been made on this network yet.</Empty>;
  if (shown.length === 0) {
    return (
      <div className="empty">
        No proposals match these filters.
        <button type="button" className="button quiet small" onClick={onClear}>Clear filters</button>
      </div>
    );
  }
  const open = shown.filter(({ status }) => status === "pending").sort(byUrgency);
  const waiting = waitingPayouts(shown);
  const decided = shown.filter(({ status, payout }) => status !== "pending" && payout?.status !== "waiting");
  return (
    <>
      {open.length > 0 ? <Group title="Open" proposals={open} /> : null}
      {waiting.length > 0 ? (
        <Section title="Payouts waiting" aside={<span>{waiting.length}</span>}><WaitingPayouts payouts={waiting} /></Section>
      ) : null}
      {decided.length > 0 ? <Group title="Decided" proposals={decided} /> : null}
    </>
  );
}

function Group({ title, proposals }: { title: string; proposals: ProposalSummary[] }) {
  return (
    <Section title={title} aside={<span>{proposals.length}</span>}>
      <ProposalList proposals={proposals} />
    </Section>
  );
}

const LAYERS: [ProposalFilters["layer"], string][] = [
  ["all", "All areas"], ["protocol", "Protocol"], ["validator", "Validator set"]
];
const STATUSES: [ProposalFilters["status"], string][] = [
  ["all", "All statuses"],
  ...PROPOSAL_STATUSES.map((status) => [status, statusLabel({ status })] as [typeof status, string]),
  ...PAYOUT_STATE_LABELS
];

function FilterBar({
  filters,
  proposals,
  onFilter
}: {
  filters: ProposalFilters;
  proposals: ProposalSummary[];
  onFilter: Dispatch<SetStateAction<ProposalFilters>>;
}) {
  const { wallet } = useConsole();
  const update = (patch: Partial<ProposalFilters>) => onFilter((current) => ({ ...current, ...patch }));
  const types = [...new Set(proposals.map(({ type }) => type))].sort();
  return (
    <div className="filters" role="search">
      <label className="search">
        <Search size={16} />
        <input
          type="search"
          aria-label="Search proposals"
          placeholder="Search by title, proposer or #number"
          value={filters.search}
          onChange={(event) => update({ search: event.target.value })}
        />
      </label>
      <FilterSelect label="Area" value={filters.layer} options={LAYERS} onChange={(layer) => update({ layer })} />
      <FilterSelect label="Status" value={filters.status} options={STATUSES} onChange={(status) => update({ status })} />
      <FilterSelect
        label="Type"
        value={filters.type}
        options={[["all", "All types"], ...types.map((type) => [type, typeLabel(type)] as [string, string])]}
        onChange={(type) => update({ type })}
      />
      <div className="toggles">
        {wallet.account ? (
          <Toggle on={filters.needsVote} onToggle={(needsVote) => update({ needsVote })}>Needs my vote</Toggle>
        ) : null}
        <Toggle on={filters.expiringSoon} onToggle={(expiringSoon) => update({ expiringSoon })}>Ending soon</Toggle>
        <Toggle on={filters.emergency} onToggle={(emergency) => update({ emergency })}>Emergency</Toggle>
      </div>
    </div>
  );
}

function FilterSelect<T extends string>({
  label,
  value,
  options,
  onChange
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  return (
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value as T)}>
      {options.map(([option, text]) => (
        <option key={option} value={option}>{text}</option>
      ))}
    </select>
  );
}

export function Toggle({
  on,
  onToggle,
  children
}: {
  on: boolean;
  onToggle: (on: boolean) => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className="toggle" aria-pressed={on} onClick={() => onToggle(!on)}>
      {children}
    </button>
  );
}
