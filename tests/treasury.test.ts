import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
    payable_at: { __time__: [2027, 1, 8, 0, 0, 0, 250000] }, ...overrides
  };
}

beforeEach(() => {
  votes = [vote()];
  state = { "dao.payouts:1": payout(), "currency.balances:dao": { __fixed__: "250.5" } };
  methods = ["schedule_payout", "pay", "cancel_payout", "get_payout"];
  index = null;
  unanswered = [];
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

it.each([
  { held: { __fixed__: "99.999999999999999999999999999999" }, covered: false },
  { held: 100, covered: true },
  { held: { __big_int__: "9007199254740993000" }, covered: true },
  { held: undefined, covered: null }
])("compares the payout exactly with what the treasury holds ($held)", async ({ held, covered }) => {
  state["currency.balances:dao"] = held;
  expect((await service().proposal("local", "validator", 1))?.payout?.covered).toBe(covered);
});

it("fails instead of hiding a payout that the node did not answer for", async () => {
  unanswered = ["dao.payouts:1"];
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

it("asks for a registered account where only those can spend", async () => {
  vi.spyOn(XianReadClient.prototype, "nextNonce").mockResolvedValue(3);
  state["_accounts.policy"] = { version: 2, transition_chi: 4096 };
  state[`currency.balances:${ALICE}`] = 5;
  expect(await service().recipient("local", ALICE)).toEqual({ kind: "account", known: false });
  state[`_accounts.records:${ALICE}`] = { version: 2 };
  expect(await service().recipient("local", ALICE)).toEqual({ kind: "account", known: true });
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
