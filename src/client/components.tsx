import { failureNotice } from "@xian-tech/web-kit";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { extractUrls } from "../shared/format";

export type Tone = "open" | "good" | "bad" | "quiet";

const STATUS_TONES: Record<string, Tone> = {
  pending: "open",
  leaving: "open",
  approved: "good",
  payout_waiting: "open",
  paid: "good",
  executed: "good",
  scheduled: "good",
  applied: "good",
  active: "good",
  refused: "bad",
  jailed: "bad"
};

export function Status({ status, children }: { status: string; children: ReactNode }) {
  return <span className={`status ${STATUS_TONES[status] ?? "quiet"}`}>{children}</span>;
}

/** Why a transaction did not succeed, or that nobody knows yet whether it ran. */
export function SendingProblem({ error }: { error: unknown }) {
  const { kind, title, message } = failureNotice(error, "");
  return (
    <div className={kind === "error" ? "notice error" : "notice"} role="alert">
      {title ? <><strong>{title}.</strong> </> : null}{message}
    </div>
  );
}

export function PageHeader({
  title,
  children,
  action
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {children ? <p>{children}</p> : null}
      </div>
      {action}
    </header>
  );
}

export function Section({
  title,
  aside,
  children
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="section">
      <div className="section-title">
        <h2>{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** `columns` packs many short facts; `wide` leaves room for hashes and addresses. */
export function Facts({ children, layout }: { children: ReactNode; layout?: "columns" | "wide" }) {
  return <dl className={layout ? `facts ${layout}` : "facts"}>{children}</dl>;
}

export function Fact({ label, children, copy }: { label: string; children: ReactNode; copy?: string | null }) {
  return (
    <div className="fact">
      <dt>{label}</dt>
      <dd>
        {children}
        {copy ? <CopyButton value={copy} label={`Copy ${label.toLowerCase()}`} iconOnly /> : null}
      </dd>
    </div>
  );
}

/** Placeholder lines while a list loads, announced once to screen readers. */
export function Loading({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div className="loading" role="status">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, row) => (
        <span key={row} className="skeleton" />
      ))}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function ReferenceLinks({
  uri,
  summary
}: {
  uri?: string | null;
  summary?: string | null;
}) {
  const urls = new Set<string>();
  const direct = safeExternalUrl(uri);
  if (direct) {
    urls.add(direct);
  }
  for (const url of extractUrls(summary)) {
    urls.add(url);
  }
  if (urls.size === 0) {
    return null;
  }
  return (
    <div className="reference-links">
      {[...urls].map((url) => (
        <a key={url} className="reference-link" href={url} target="_blank" rel="noreferrer">
          Open reference: {hostOf(url)}
          <ArrowUpRight size={14} />
        </a>
      ))}
    </div>
  );
}

const COPIED_MS = 1600;

export function CopyButton({
  value,
  label = "Copy",
  iconOnly = false
}: {
  value: string;
  label?: string;
  iconOnly?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const text = copied ? "Copied" : label;
  return (
    <button
      type="button"
      className={iconOnly ? "icon-button" : "button quiet small"}
      aria-label={text}
      title={text}
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => setCopied(true));
      }}
    >
      {copied ? <Check size={14} className="pop" /> : <Copy size={14} />}
      {iconOnly ? null : text}
    </button>
  );
}

export function safeExternalUrl(value?: string | null): string | null {
  if (!value) {
    return null;
  }
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function hostOf(value: string): string {
  try {
    return new URL(value).host || value;
  } catch {
    return value;
  }
}

export function formatDateTime(value?: string | null): string | null {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    return value;
  }
  return date.toLocaleString();
}

/** A moment with its time zone, for people who agree on it from different places. */
export function formatMoment(value: string): string {
  return new Date(value).toLocaleString(undefined, { timeZoneName: "short" });
}

export function shortHash(value?: string | null, size = 8): string | null {
  if (!value) {
    return null;
  }
  if (value.length <= size * 2 + 3) {
    return value;
  }
  return `${value.slice(0, size)}…${value.slice(-size)}`;
}
