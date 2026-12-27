export function shortAddress(value: string | null | undefined, size = 6): string {
  if (!value) {
    return "unknown";
  }
  if (value.length <= size * 2 + 3) {
    return value;
  }
  return `${value.slice(0, size)}...${value.slice(-size)}`;
}

export const NATIVE_TOKEN = "currency";

/** The two kinds of names that can hold tokens: a contract, or the address of an account. */
export const CONTRACT_OR_ACCOUNT = /^(?:[a-z][a-z0-9_]*|[0-9a-f]{64})$/;
export const CONTRACT_NAME = /^[a-z][a-z0-9_]*$/;

/** JSON-safe form of an integer returned by the V2 client or BDS. */
export function exactInteger(value: unknown): number | string | null {
  if (isRecord(value)) value = value.__big_int__;
  if (typeof value === "number") return Number.isSafeInteger(value) ? value : null;
  if (typeof value !== "bigint" && !(typeof value === "string" && /^-?\d+$/.test(value))) return null;
  const integer = BigInt(value);
  const small = Number(integer);
  return Number.isSafeInteger(small) ? small : integer.toString();
}

export function asNumber(value: unknown, fallback = 0): number {
  const integer = exactInteger(value);
  return typeof integer === "number" ? integer : fallback;
}

export function amountValue(value: unknown): number | string | null {
  if (isRecord(value)) value = value.__fixed__ ?? value.__big_int__;
  return typeof value === "string" ? value : exactInteger(value);
}

/** Group the integer digits with thin spaces; the digits themselves never change. */
export function formatAmount(value: number | string | bigint | null | undefined): string {
  if (value == null) return "—";
  const [integer, ...fraction] = String(value).split(".");
  return [integer!.replace(/\B(?=(\d{3})+$)/g, "\u202f"), ...fraction].join(".");
}

/** A token by the name nobody else can use: its contract, or XIAN for the one of the network. */
export function tokenName(contract: string): string {
  return contract === NATIVE_TOKEN ? "XIAN" : contract;
}

export function positiveAmount(value: number | string | null | undefined): boolean {
  const text = String(value ?? "0");
  return !text.startsWith("-") && /[1-9]/.test(text);
}

export function timestampMicros(value: string | null | undefined): bigint | null {
  if (!value) return null;
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) return null;
  // Date.parse resolves offsets but truncates fractional seconds to milliseconds.
  const fraction = /\d{2}:\d{2}:\d{2}\.(\d+)/.exec(value)?.[1] ?? "";
  return BigInt(milliseconds) * 1_000n + BigInt(fraction.padEnd(6, "0").slice(3, 6));
}

/** The ISO form of a contract's UTC time. */
export function normalizeDate(value: unknown): string | null {
  if (typeof value === "string") {
    const utc = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?)$/.exec(value);
    return utc ? `${utc[1]}T${utc[2]}Z` : value;
  }
  if (isRecord(value) && Array.isArray(value.__time__)) {
    const [year, month, day, hour, minute, second, microsecond] = value.__time__;
    const fraction = microsecond ? `.${String(microsecond).padStart(6, "0")}` : "";
    return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(
      second,
    )}${fraction}Z`;
  }
  return null;
}

function pad(value: unknown): string {
  return String(value ?? 0).padStart(2, "0");
}

/** True once an ISO expiry timestamp has been reached (the chain rejects votes from then on). */
export function isPastExpiry(expiresAt: string | null | undefined, now = Date.now()): boolean {
  const expiry = timestampMicros(expiresAt);
  return expiry !== null && expiry <= now * 1_000;
}

const EXPIRING_SOON_MS = 48 * 60 * 60 * 1000;

/** True while an expiry is still ahead but within the next 48 hours. */
export function isExpiringSoon(expiresAt: string | null | undefined, now = Date.now()): boolean {
  const expiry = timestampMicros(expiresAt);
  return expiry !== null && expiry > now * 1_000 && expiry <= (now + EXPIRING_SOON_MS) * 1_000;
}

export function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function titleFromPayload(kind: string, type: string, payload: unknown): string {
  if (kind === "validator_vote" || isValidatorVoteType(type)) {
    return validatorVoteTitle(type, payload);
  }
  return (
    (isRecord(payload) && governanceTitle(kind, payload)) || (type || kind).replaceAll("_", " ")
  );
}

/** Title of a `governance` proposal of a known kind. */
function governanceTitle(kind: string, payload: Record<string, unknown>): string | null {
  switch (kind) {
    case "state_patch":
      return `State patch ${asScalar(payload.patch_id)}`.trim();
    case "contract_call":
      return `${payload.target_contract ?? "contract"}.${payload.target_function ?? "call"}`;
    case "protocol_upgrade":
      return `Upgrade to protocol ${asScalar(payload.protocol)}`;
    case "protocol_cancel":
      return `Cancel upgrade to protocol ${asScalar(payload.protocol)}`;
    default:
      return null;
  }
}

const VALIDATOR_VOTE_TYPES = new Set([
  "add_member",
  "remove_member",
  "jail_member",
  "unjail_member",
  "slash_member",
  "set_member_power",
  "change_registration_fee",
  "reward_change",
  "dao_payout",
  "chi_cost_change",
  "change_types",
  "update_policy",
  "topic_vote"
]);

function isValidatorVoteType(type: string): boolean {
  return VALIDATOR_VOTE_TYPES.has(type);
}

/**
 * Build a human-scannable title for a `validators` vote from its type and
 * raw `arg`. `validators` proposals carry no on-chain summary, so without
 * this every `slash_member` / `update_policy` row would look identical.
 */
function validatorVoteTitle(type: string, arg: unknown): string {
  switch (type) {
    case "add_member":
      return `Add validator ${shortAddress(asAccount(arg), 6)}`;
    case "remove_member":
      return `Remove validator ${shortAddress(asAccount(arg), 6)}`;
    case "unjail_member":
      return `Unjail validator ${shortAddress(asAccount(arg), 6)}`;
    case "jail_member":
      return `Jail validator ${shortAddress(argMember(arg), 6)}`;
    case "slash_member": {
      const bps = isRecord(arg) ? asNumber(arg.slash_bps) : 0;
      return `Slash validator ${shortAddress(argMember(arg), 6)} (${bps} bps)`;
    }
    case "set_member_power": {
      const power = isRecord(arg) ? exactInteger(arg.power) ?? 0 : 0;
      return `Set power of ${shortAddress(argMember(arg), 6)} to ${power}`;
    }
    case "change_registration_fee":
      return `Change registration fee to ${asScalar(arg)}`;
    case "reward_change":
      return "Change reward split";
    case "chi_cost_change":
      return `Change chi cost to ${asScalar(arg)}`;
    case "dao_payout":
      return daoPayoutTitle(arg);
    case "change_types":
      return "Change validator vote types";
    case "update_policy":
      return `Update policy${policySummary(arg)}`;
    case "topic_vote": {
      const topic = isRecord(arg) ? asString(arg.topic) ?? "" : asString(arg) ?? "";
      return topic ? `Topic: ${topic}` : "Topic vote";
    }
    default:
      return type.replaceAll("_", " ");
  }
}

function policySummary(arg: unknown): string {
  if (!isRecord(arg)) {
    return "";
  }
  const keys = Object.keys(arg);
  const parts = keys.slice(0, 3).map((key) => `${key}=${asScalar(arg[key])}`);
  if (keys.length > 3) parts.push(`${keys.length - 3} more`);
  return parts.length ? ` (${parts.join(", ")})` : "";
}

function daoPayoutTitle(arg: unknown): string {
  if (!isRecord(arg)) return "Treasury payout";
  const amount = `${formatAmount(amountValue(arg.amount))} ${tokenName(asScalar(arg.contract_name))}`;
  return `Treasury payout of ${amount} to ${shortAddress(asString(arg.to))}`;
}

function argMember(arg: unknown): string | null {
  if (isRecord(arg)) {
    return asString(arg.member);
  }
  return null;
}

function asAccount(arg: unknown): string | null {
  if (typeof arg === "string") {
    return arg;
  }
  return argMember(arg);
}

function asScalar(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "object") {
    return Array.isArray(value) ? `[${value.length}]` : String(amountValue(value) ?? "{…}");
  }
  return String(value);
}

const URL_PATTERN = /\bhttps?:\/\/[^\s<>"')]+/gi;

/**
 * Extract safe http(s) URLs embedded in free text (e.g. proposal summaries),
 * so the UI can surface discussion / PR links without an off-chain store.
 */
export function extractUrls(value: string | null | undefined): string[] {
  if (!value) {
    return [];
  }
  const matches = value.match(URL_PATTERN);
  if (!matches) {
    return [];
  }
  const seen = new Set<string>();
  for (const match of matches) {
    const trimmed = match.replace(/[.,;]+$/, "");
    try {
      const url = new URL(trimmed);
      if (url.protocol === "http:" || url.protocol === "https:") {
        seen.add(url.toString());
      }
    } catch {
      // ignore malformed URLs
    }
  }
  return [...seen];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function percent(numerator: number | string, denominator: number | string): number {
  const value = BigInt(numerator);
  const max = BigInt(denominator);
  if (value <= 0n || max <= 0n) return 0;
  if (value >= max) return 100;
  return Number((value * 10000n) / max) / 100;
}
