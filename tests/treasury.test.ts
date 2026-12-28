import { ed25519 } from "@noble/curves/ed25519.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TransportError } from "@xian-tech/client";

import { GovernanceService } from "../src/server/governanceService";
import { XianReadClient } from "../src/server/rpc";

const network = {
  id: "local", name: "Local", rpcUrl: "http://localhost",
  governanceContract: "governance", membershipContract: "validators"
};
const ALICE = "a".repeat(64);
const VOTERS = ["1", "2", "3", "4", "5"].map((digit) => digit.repeat(64));

/** The state, votes and index of a pretended node. */
let state: Record<string, unknown>;
let votes: Record<string, unknown>[];
let methods: string[];
let index: Awaited<ReturnType<XianReadClient["indexedHoldings"]>>;
let unanswered: string[];
/** What `get_payout` says about the date. The stored one is only the earliest. */
let dueDates: Record<number, unknown>;

function vote(overrides: Record<string, unknown> = {}) {
  return {
    type: "dao_payout", status: "approved", proposer: VOTERS[0], yes: 4, no: 0, yes_weight: 40, no_weight: 0,
    required_yes_weight: 40, total_weight_snapshot: 50, created_at: { __time__: [2027, 1, 1, 0, 0, 0, 0] },
    arg: { contract_name: "currency", amount: 100, to: ALICE }, ...overrides
  };
}

function payout(overrides: Record<string, unknown> = {}) {
  return {
    contract_name: "currency", amount: 100, to: ALICE, status: "waiting",
    payable_at: { __time__: [2027, 1, 7, 23, 59, 58, 0] }, ...overrides
  };
}

beforeEach(() => {
  votes = [vote()];
  state = { "dao.payouts:1": payout(), "currency.balances:dao": { __fixed__: "250.5" } };
  methods = ["schedule_payout", "pay", "cancel_payout", "get_payout"];
  index = null;
  unanswered = [];
  dueDates = { 1: { __time__: [2027, 1, 8, 0, 0, 0, 250000] } };
  const read = XianReadClient.prototype;
  vi.spyOn(read, "getState").mockImplementation(async (contract, name, keys = []) => {
    const key = [`${contract}.${name}`, ...keys].join(":");
    if (unanswered.includes(key)) throw new TransportError("request failed");
    if (key === "validators.total_votes") return votes.length;
    return state[key] ?? null;
  });
  vi.spyOn(read, "scanKeySuffixes").mockImplementation(async (prefix) =>
    Object.keys(state).filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length)));
  vi.spyOn(read, "call").mockImplementation(async (_contract, method, kwargs = {}) => {
    if (method === "get_payout") {
      if (unanswered.includes("get_payout")) throw new TransportError("request failed");
      return { ...state[`dao.payouts:${kwargs.proposal_id}`] as object, payable_at: dueDates[Number(kwargs.proposal_id)] };
    }
    if (method === "get_vote") return votes[Number(kwargs.proposal_id) - 1];
    if (method === "get_vote_records") return VOTERS.map((voter) => ({ voter, vote: "yes", weight: 10 }));
    return [];
  });
  vi.spyOn(read, "listEvents").mockRejectedValue(new Error("no index"));
  vi.spyOn(read, "recentEvents").mockResolvedValue({ available: false, items: [] } as never);
  vi.spyOn(read, "getChainStatus").mockResolvedValue({
    chainId: "c", latestHeight: 5, latestBlockTime: null, catchingUp: false, nodeMoniker: "n"
  });
  vi.spyOn(read, "contractMethods").mockImplementation(async () => methods);
  vi.spyOn(read, "tokenBalance").mockImplementation(async (token) => {
    const balance = state[`${token}.balances:dao`];
    if (balance === undefined) throw new Error(`'${token}' is no token`);
    return balance;
  });
  vi.spyOn(read, "indexedHoldings").mockImplementation(async () => index);
  vi.spyOn(read, "contractExists").mockImplementation(async (name) => name === "con_dao_builders");
});

afterEach(() => { vi.restoreAllMocks(); });

const service = () => new GovernanceService([network]);

it("shows a waiting payout with its exact date, its cancellations and whether the treasury covers it", async () => {
  state["dao.cancel_weights:1"] = 10;
  state[`dao.has_cancelled:1:${VOTERS[4]}`] = true;

  const expected = {
    status: "waiting", token: "currency", amount: 100, to: ALICE, payableAt: "2027-01-08T00:00:00.250000Z",
    cancelledWeight: 10, cancellingWeight: 11, cancelledBy: [VOTERS[4]], covered: true
  };
  expect((await service().proposal("local", "validator", 1))?.payout).toEqual(expected);
  expect((await service().proposals("local")).proposals[0]?.payout).toEqual(expected);
});

it("takes the date from the contract, which counts the wait from the block after the approval", async () => {
  dueDates[1] = { __time__: [2027, 1, 17, 0, 0, 0, 0] };
  expect((await service().proposal("local", "validator", 1))?.payout?.payableAt).toBe("2027-01-17T00:00:00Z");
  // In the block of the approval nobody knows the date yet.
  dueDates[1] = null;
  expect((await service().proposal("local", "validator", 1))?.payout).toMatchObject({ status: "waiting", payableAt: null });
});

it.each([
  { held: { __fixed__: "99.999999999999999999999999999999" }, covered: false },
  { held: 100, covered: true },
  { held: { __big_int__: "9007199254740993000" }, covered: true },
  { held: undefined, covered: null }
])("compares the payout exactly with what the treasury holds ($held)", async ({ held, covered }) => {
  state["currency.balances:dao"] = held;
  expect((await service().proposal("local", "validator", 1))?.payout?.covered).toBe(covered);
});

it.each(["dao.payouts:1", "get_payout"])("fails instead of hiding a payout when the node does not answer %s", async (question) => {
  unanswered = [question];
  vi.useFakeTimers();
  const list = expect(service().proposals("local")).rejects.toThrow("request failed");
  await vi.runAllTimersAsync();
  await list;
  vi.useRealTimers();
});

it("shows a payout that nobody cancelled, also when the node can't list who did", async () => {
  const scan = vi.spyOn(XianReadClient.prototype, "scanKeySuffixes");
  scan.mockRejectedValue(new Error("ABCI query failed"));
  const proposal = await service().proposal("local", "validator", 1);
  expect(proposal!.payout).toMatchObject({ cancelledWeight: 0, cancelledBy: [] });

  scan.mockRejectedValue(new TransportError("request failed"));
  await expect(service().proposal("local", "validator", 1)).rejects.toThrow("request failed");
});

it("keeps showing the holdings while the index does not answer", async () => {
  vi.spyOn(XianReadClient.prototype, "indexedHoldings").mockRejectedValue(new TransportError("request failed"));
  expect(await service().treasury("local")).toMatchObject({
    indexed: false, unlisted: 0, holdings: [{ token: "currency", balance: "250.5" }]
  });
});

it("fails on a payout record it can't read instead of showing a wrong one", async () => {
  state["dao.payouts:1"] = payout({ amount: null });
  await expect(service().proposal("local", "validator", 1)).rejects.toThrow("unexpected payout record");
  state["dao.payouts:1"] = payout();
  dueDates[1] = undefined;
  await expect(service().proposal("local", "validator", 1)).rejects.toThrow("unexpected payout record");
});

it("reads no payout for other votes, for open ones and from a treasury that pays at once", async () => {
  votes = [vote({ status: "pending" }), vote({ type: "topic_vote" }), vote()];
  const { proposals } = await service().proposals("local");
  expect(proposals.map(({ payout: found }) => found ?? null)).toEqual([null, null, null]);
});

it("lists what the treasury holds with the index and without it", async () => {
  votes = [vote(), vote({ arg: { contract_name: "con_usd", amount: 1, to: ALICE } })];
  state["con_usd.balances:dao"] = 0;
  state["con_usd.metadata:token_symbol"] = "USD";

  expect(await service().treasury("local")).toEqual({
    waits: true, indexed: false, unlisted: 0,
    holdings: [{ token: "currency", symbol: null, balance: "250.5" }, { token: "con_usd", symbol: "USD", balance: 0 }]
  });
  index = {
    total: 5,
    holdings: [{ token: "con_gold", symbol: "GLD", balance: "7.5" }, { token: "currency", symbol: "XIAN", balance: 1 }]
  };
  expect(await service().treasury("local")).toEqual({
    waits: true, indexed: true, unlisted: 3,
    holdings: [
      { token: "currency", symbol: null, balance: "250.5" },
      { token: "con_usd", symbol: "USD", balance: 0 },
      { token: "con_gold", symbol: "GLD", balance: "7.5" }
    ]
  });
});

it("knows a treasury that pays as soon as the vote is approved", async () => {
  methods = ["transfer_from_dao"];
  expect((await service().treasury("local")).waits).toBe(false);
});

it("reads the treasury's balance of one token, or says that it is unknown", async () => {
  expect(await service().holding("local", "currency")).toMatchObject({ balance: "250.5" });
  expect(await service().holding("local", "con_missing")).toEqual({ token: "con_missing", symbol: null, balance: null });
});

it("tells a deployed contract from a name that anybody could still take", async () => {
  expect(await service().recipient("local", "con_dao_builders")).toEqual({ kind: "contract", known: true });
  expect(await service().recipient("local", "con_dao_missing")).toEqual({ kind: "contract", known: false });
});

it("knows an account by its balance or its transactions", async () => {
  const nonce = vi.spyOn(XianReadClient.prototype, "nextNonce").mockResolvedValue(0);
  expect(await service().recipient("local", ALICE)).toEqual({ kind: "account", known: false });
  state[`currency.balances:${ALICE}`] = 0;
  expect(await service().recipient("local", ALICE)).toEqual({ kind: "account", known: true });
  delete state[`currency.balances:${ALICE}`];
  nonce.mockResolvedValue(3);
  expect(await service().recipient("local", ALICE)).toEqual({ kind: "account", known: true });
});

describe("on a network that takes only new keys", () => {
  // Hashes, so no Ed25519 keys: the first is a point of the wrong order, the second is no point.
  const NEW = ["0a441ce1a9c4bd21ba4a6d6c3b0ba0f0d4a3b9a4f7a0c1e8a45d7b8e3f1c2d02", `02${"00".repeat(31)}`];
  const OLD = bytesToHex(ed25519.getPublicKey(new Uint8Array(32).fill(7)));
  const strict = (settings = {}) => {
    state["_accounts.policy"] = { version: 2, transition_chi: 4096, ...settings };
    vi.spyOn(XianReadClient.prototype, "nextNonce").mockResolvedValue(0);
  };
  const check = (address: string) => service().recipient("local", address);

  it.each(NEW)("takes the account %s that never sent anything like on any other network", async (address) => {
    strict();
    expect(await check(address)).toEqual({ kind: "account", known: false });
    state[`currency.balances:${address}`] = 5;
    expect(await check(address)).toEqual({ kind: "account", known: true });
  });

  it("leaves old addresses alone where old keys still sign", async () => {
    strict({ version: 1, enrollment_open: false });
    state[`currency.balances:${OLD}`] = 5;
    expect(await check(OLD)).toEqual({ kind: "account", known: true });
  });

  it("recognizes an old address that can no longer spend, also with a balance", async () => {
    strict();
    state[`currency.balances:${OLD}`] = 5;
    expect(await check(OLD)).toEqual({ kind: "account", known: false, old: true });
    state[`_accounts.legacy:${OLD}`] = true;
    strict({ enrollment_open: false });
    expect(await check(OLD)).toEqual({ kind: "account", known: false, old: true });
  });

  it("accepts an old address that has its new keys or can still get them", async () => {
    strict({ enrollment_open: true });
    state[`_accounts.legacy:${OLD}`] = true;
    expect(await check(OLD)).toEqual({ kind: "account", known: true });
    strict({ enrollment_open: false });
    state[`_accounts.records:${OLD}`] = { version: 1 };
    expect(await check(OLD)).toEqual({ kind: "account", known: true });
  });

  it("does not guess when the node leaves a question open", async () => {
    strict({ enrollment_open: true });
    unanswered = [`_accounts.legacy:${OLD}`];
    await expect(check(OLD)).rejects.toThrow();
  });
});

it("adds what happened to the payout to the history of its proposal", async () => {
  const event = (id: number, status: string, proposalId = 1) => ({
    id, contract: "dao", event: "TreasuryPayout", blockHeight: id, txHash: "ab", createdAt: "2027-01-01T00:00:00Z",
    signer: VOTERS[3], dataIndexed: { proposal_id: proposalId, status, to: ALICE },
    data: { contract_name: "currency", amount: 100 }
  });
  const events = [event(1, "waiting"), event(2, "paid"), event(3, "cancelled", 2)];
  vi.spyOn(XianReadClient.prototype, "listEvents").mockImplementation(async (contract, name) =>
    contract === "dao" && name === "TreasuryPayout" ? events as never : []);
  vi.spyOn(XianReadClient.prototype, "recentEvents").mockResolvedValue({ available: true, items: events } as never);

  const timeline = (await service().proposal("local", "validator", 1))?.timeline;
  expect(timeline?.map(({ title, actor }) => [title, actor])).toEqual([
    ["Payout scheduled #1", VOTERS[3]], ["Paid out #1", VOTERS[3]]
  ]);
  expect((await service().history("local")).events.map(({ title }) => title)).toEqual([
    "Payout cancelled #2", "Paid out #1", "Payout scheduled #1"
  ]);
});
