import type { ProposalSummary, VoteRecord } from "../shared/types";
import { percent } from "../shared/format";
import { formatAmount, quorumStanding } from "./present";

/**
 * Yes and no weight against the weight needed to pass, on a scale of the whole
 * voting weight. With vote records, every validator is one segment.
 */
export function QuorumTrack({
  proposal,
  votes = [],
  nameOf
}: {
  proposal: ProposalSummary;
  votes?: VoteRecord[];
  nameOf?: (account: string) => string;
}) {
  const { yesWeight, noWeight, requiredYesWeight, totalWeightSnapshot } = proposal;
  const { yesShare, noShare, thresholdShare } = quorumStanding(proposal);
  const summary =
    `${formatAmount(yesWeight)} yes and ${formatAmount(noWeight)} no of ` +
    `${formatAmount(totalWeightSnapshot)} voting weight, ${formatAmount(requiredYesWeight)} needed`;
  return (
    <div className="track" role="img" aria-label={summary}>
      <div className="track-fill">
        {votes.length > 0 ? (
          sortVotes(votes).map((vote) => (
            <span
              key={vote.voter}
              className={vote.vote ?? "waiting"}
              style={{ width: `${percent(vote.weight, totalWeightSnapshot)}%` }}
              title={`${nameOf?.(vote.voter) ?? vote.voter}: ${vote.vote ?? "not voted"}, weight ${formatAmount(vote.weight)}`}
            />
          ))
        ) : (
          <>
            <span className="yes" style={{ width: `${yesShare}%` }} />
            <span className="no" style={{ width: `${noShare}%` }} />
          </>
        )}
      </div>
      <span className="track-mark" style={{ left: `${thresholdShare}%` }} />
    </div>
  );
}

const SIDES = ["yes", "no", null];

/** Yes, then no, then not voted; the heaviest first within each side. */
export function sortVotes(votes: VoteRecord[]): VoteRecord[] {
  return [...votes].sort(
    (left, right) =>
      SIDES.indexOf(left.vote) - SIDES.indexOf(right.vote) ||
      Number(BigInt(right.weight) - BigInt(left.weight)),
  );
}
