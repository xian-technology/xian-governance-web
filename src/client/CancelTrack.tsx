import { percent } from "../shared/format";
import type { Payout } from "../shared/types";
import { formatAmount } from "./present";

/** How much of the voting weight that cancels a payout has cancelled it. */
export function CancelTrack({ payout: { cancelledWeight, cancellingWeight } }: { payout: Payout }) {
  const sentence = `${formatAmount(cancelledWeight)} of ${formatAmount(cancellingWeight)} voting weight cancelled it`;
  return (
    <div className="cancel-track">
      <div className="track-fill" aria-hidden="true">
        <span className="cancelled" style={{ width: `${percent(cancelledWeight, cancellingWeight)}%` }} />
      </div>
      <span className="standing-line">{sentence}</span>
    </div>
  );
}
