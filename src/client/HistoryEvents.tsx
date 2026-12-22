import type { GovernanceHistoryEvent } from "../shared/types";
import { formatDateTime, shortHash } from "./components";
import { useAccountName } from "./console";
import { Link } from "./Link";
import { formatAmount, timeAgo } from "./present";
import { proposalRoute } from "./ProposalRow";

export function HistoryEvents({ events, linked = false }: { events: GovernanceHistoryEvent[]; linked?: boolean }) {
  const nameOf = useAccountName();
  return (
    <ol className="events">
      {events.map((event, index) => (
        <li key={`${event.txHash ?? "event"}-${event.id ?? index}-${event.event}`}>
          <strong>{linked ? <EventTitle event={event} /> : event.title}</strong>
          <span>
            {event.actor ? `${nameOf(event.actor)}, ` : ""}
            <EventTime at={event.createdAt} />
          </span>
          {linked ? null : <EventLocation event={event} />}
        </li>
      ))}
    </ol>
  );
}

function EventTime({ at }: { at: string | null | undefined }) {
  return <time title={formatDateTime(at) ?? undefined}>{timeAgo(at) ?? "unknown time"}</time>;
}

function EventTitle({ event }: { event: GovernanceHistoryEvent }) {
  const { layer, proposalId, title } = event;
  if (layer === "unknown" || proposalId == null) return title;
  return <Link to={proposalRoute({ layer, proposalId })}>{title}</Link>;
}

function EventLocation({ event }: { event: GovernanceHistoryEvent }) {
  if (event.blockHeight == null) return null;
  return (
    <span title={event.txHash ?? undefined}>
      Block {formatAmount(event.blockHeight)}
      {event.txHash ? <code>{shortHash(event.txHash, 6)}</code> : null}
    </span>
  );
}
