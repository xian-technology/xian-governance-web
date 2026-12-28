import { ed25519 } from "@noble/curves/ed25519.js";

import { amountUnits } from "../shared/amounts.js";
import { amountValue, asString, exactInteger, isRecord, NATIVE_TOKEN, normalizeDate } from "../shared/format.js";
import { PAYOUT_STATUSES } from "../shared/types.js";
import type { Holding, Payout, ProposalSummary, RecipientCheck, Treasury } from "../shared/types.js";
import { whenRefused, type XianReadClient } from "./rpc.js";

/** The `validators` contract pays from this one; no setting can move the treasury. */
export const TREASURY = "dao";
const STRICT_POLICY_VERSION = 2;

/**
 * The payout that an approved `dao_payout` started, or null when the treasury
 * paid at once. A read that the node did not answer fails: a page without the
 * payout would hide it from those who can still cancel it.
 */
export async function readPayout(
  client: XianReadClient,
  proposal: Pick<ProposalSummary, "type" | "status" | "proposalId" | "totalWeightSnapshot" | "requiredYesWeight">,
): Promise<Payout | null> {
  if (proposal.type !== "dao_payout" || proposal.status !== "approved") return null;
  const id = String(proposal.proposalId);
  if (await client.getState(TREASURY, "payouts", [id]) === null) return null;
  // The stored date is only the earliest: the wait starts with the block after the approval.
  const payout = parsePayout(await client.call(TREASURY, "get_payout", { proposal_id: proposal.proposalId }));
  const [cancelledWeight, cancelledBy, holding] = await Promise.all([
    client.getState(TREASURY, "cancel_weights", [id]),
    client.scanKeySuffixes(`${TREASURY}.has_cancelled:${id}:`).catch(whenRefused(() => [])),
    readBalance(client, payout.token)
  ]);
  const [held, asked] = [amountUnits(holding), amountUnits(payout.amount)];
  return {
    ...payout,
    cancelledWeight: exactInteger(cancelledWeight) ?? 0,
    // As much weight as leaves too little to have approved the vote.
    cancellingWeight:
      exactInteger(BigInt(proposal.totalWeightSnapshot) - BigInt(proposal.requiredYesWeight) + 1n)!,
    cancelledBy,
    covered: held === null ? null : held >= asked!
  };
}

function parsePayout(record: unknown): Pick<Payout, "status" | "token" | "amount" | "to" | "payableAt"> {
  const fields = isRecord(record) ? record : {};
  const status = PAYOUT_STATUSES.find((known) => known === fields.status);
  const token = asString(fields.contract_name);
  const amount = amountValue(fields.amount);
  const to = asString(fields.to);
  const payableAt = normalizeDate(fields.payable_at);
  const dated = payableAt !== null || fields.payable_at === null;
  if (!status || !token || amountUnits(amount) === null || !to || !dated) {
    throw new Error("unexpected payout record");
  }
  return { status, token, amount: amount!, to, payableAt };
}

/** What the treasury holds of a token, or null when that can't be read. */
async function readBalance(client: XianReadClient, token: string): Promise<Holding["balance"]> {
  return amountValue(await client.tokenBalance(token, TREASURY).catch(() => null));
}

export async function readHolding(client: XianReadClient, token: string): Promise<Holding> {
  const [balance, symbol] = await Promise.all([
    readBalance(client, token),
    client.getState(token, "metadata", ["token_symbol"]).catch(() => null)
  ]);
  return { token, symbol: asString(symbol), balance };
}

/**
 * What the treasury holds: XIAN and the tokens of `payouts` as the state has them,
 * the rest as the index knows it. Anybody can send the treasury any token.
 */
export async function readTreasury(client: XianReadClient, payouts: string[]): Promise<Treasury> {
  const read = [...new Set([NATIVE_TOKEN, ...payouts])];
  const [methods, index, holdings] = await Promise.all([
    client.contractMethods(TREASURY),
    client.indexedHoldings(TREASURY).catch(() => null),
    Promise.all(read.map((token) => readHolding(client, token)))
  ]);
  const others = (index?.holdings ?? []).filter(({ token }) => !read.includes(token));
  return {
    waits: methods.includes("pay"),
    indexed: index !== null,
    holdings: [...holdings, ...others],
    unlisted: index ? Math.max(0, index.total - index.holdings.length) : 0
  };
}

/** Whether the recipient of a payout exists. Tokens sent to one that does not can be lost. */
export async function readRecipient(client: XianReadClient, name: string): Promise<RecipientCheck> {
  return /^[0-9a-f]{64}$/.test(name)
    ? checkAccount(client, name)
    : { kind: "contract", known: await client.contractExists(name) };
}

async function checkAccount(client: XianReadClient, address: string): Promise<RecipientCheck> {
  const [policy, record] = await Promise.all([
    client.getState("_accounts", "policy"),
    client.getState("_accounts", "records", [address])
  ]);
  if (record !== null) return { kind: "account", known: true };
  // Here an Ed25519 key can't spend. It can only get new keys, if the network still offers this.
  if (isRecord(policy) && policy.version === STRICT_POLICY_VERSION && isEd25519Key(address)) {
    const listed = policy.enrollment_open === true && await client.getState("_accounts", "legacy", [address]) === true;
    return listed ? { kind: "account", known: true } : { kind: "account", known: false, old: true };
  }
  const [balance, nonce] = await Promise.all([
    client.getState(NATIVE_TOKEN, "balances", [address]),
    client.nextNonce(address).catch(whenRefused(() => 0))
  ]);
  return { kind: "account", known: balance !== null || nonce > 0 };
}

/** Every Ed25519 key passes, and one in sixteen new addresses, which are hashes. */
function isEd25519Key(address: string): boolean {
  try {
    return ed25519.Point.fromHex(address).isTorsionFree();
  } catch {
    return false;
  }
}
