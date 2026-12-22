import type { ProposalSummary } from "../shared/types";
import { getVoteTypeSpec } from "./validatorVote";

type Effect = Pick<ProposalSummary, "kind"> &
  Partial<Pick<ProposalSummary, "activationHeight" | "protocol" | "targetContract" | "targetFunction" | "type">>;

/** What approving a proposal does, in one sentence. */
export function proposalEffect(proposal: Effect): string {
  switch (proposal.kind) {
    case "state_patch":
      return proposal.activationHeight
        ? `Schedules a state patch at block ${proposal.activationHeight} once approved.`
        : "Schedules a state patch once approved.";
    case "contract_call":
      return `Executes ${proposal.targetContract ?? "contract"}.${proposal.targetFunction ?? "call"} immediately on approval.`;
    case "protocol_upgrade":
      return `Schedules protocol ${proposal.protocol} from block ${proposal.activationHeight} once approved. Validators need a release that supports it before that block.`;
    case "protocol_cancel":
      return `Cancels the scheduled upgrade to protocol ${proposal.protocol} once approved, unless its cancel cutoff has passed.`;
    default:
      return getVoteTypeSpec(proposal.type ?? "")?.description
        ?? "Applies a validator-set / policy change on approval.";
  }
}
