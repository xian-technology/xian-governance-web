import { isExpiringSoon, isPastExpiry } from "../shared/format";
import type { GovernanceLayer, ProposalSummary } from "../shared/types";
import { proposalState, type ProposalState } from "./present";

export interface ProposalFilters {
  layer: "all" | GovernanceLayer;
  status: "all" | ProposalState;
  type: "all" | string;
  needsVote: boolean;
  emergency: boolean;
  expiringSoon: boolean;
  search: string;
}

export const DEFAULT_FILTERS: ProposalFilters = {
  layer: "all",
  status: "all",
  type: "all",
  needsVote: false,
  emergency: false,
  expiringSoon: false,
  search: ""
};

export function matchesFilters(proposal: ProposalSummary, filters: ProposalFilters): boolean {
  return (
    matchesFacet(filters.layer, proposal.layer) &&
    matchesFacet(filters.status, proposalState(proposal)) &&
    matchesFacet(filters.type, proposal.type) &&
    matchesToggles(proposal, filters) &&
    matchesSearch(proposal, filters.search)
  );
}

function matchesFacet<T extends string>(wanted: "all" | T, actual: T): boolean {
  return wanted === "all" || wanted === actual;
}

function matchesToggles(proposal: ProposalSummary, filters: ProposalFilters): boolean {
  return (
    (!filters.needsVote || Boolean(proposal.viewer?.eligible)) &&
    (!filters.emergency || Boolean(proposal.emergency)) &&
    (!filters.expiringSoon || (proposal.status === "pending" && isExpiringSoon(proposal.expiresAt)))
  );
}

function matchesSearch(proposal: ProposalSummary, search: string): boolean {
  const needle = search.trim().toLowerCase();
  const haystack = [
    proposal.title,
    proposal.type,
    proposal.proposer ?? "",
    `#${proposal.proposalId}`,
    proposal.layer
  ]
    .join(" ")
    // Amounts in titles are grouped; people search for the plain number.
    .replaceAll("\u202f", "")
    .toLowerCase();
  return haystack.includes(needle);
}

/** Order open proposals by how soon voting closes; ended votes come last. */
export function byUrgency(left: ProposalSummary, right: ProposalSummary): number {
  return (
    Number(isPastExpiry(left.expiresAt)) - Number(isPastExpiry(right.expiresAt)) ||
    closingTime(left) - closingTime(right)
  );
}

function closingTime({ expiresAt }: ProposalSummary): number {
  return expiresAt ? Date.parse(expiresAt) : Number.MAX_SAFE_INTEGER;
}
