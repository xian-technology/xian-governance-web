import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/client/App";
import type { Payout, ProposalDetail, Treasury } from "../src/shared/types";

const ME = "1".repeat(64);
const OTHER = "2".repeat(64);
const ALICE = "a".repeat(64);
const DUE = "2027-01-08T12:00:00Z";

/** What the pretended server knows. Tests change it before or while the page is open. */
let chainTime: string;
let payouts: Payout[];
let overrides: Record<number, Partial<ProposalDetail>>;
let treasury: Treasury;
let recipient: { kind: string; known: boolean } | "unavailable";
let refusal: string | null;
let unconfirmed: boolean;
let account: string | null;
let weights: Record<string, number>;
const sent = vi.fn();

const payout = (changes: Partial<Payout> = {}): Payout => ({
  status: "waiting", token: "currency", amount: "2500000", to: ALICE, payableAt: DUE,
  cancelledWeight: 0, cancellingWeight: 20, cancelledBy: [], covered: true, ...changes
});

function proposal(id: number, viewer: string | null): ProposalDetail {
  const paid = payouts[id - 1] ?? null;
  return {
    networkId: "local", layer: "validator", proposalId: id, kind: "validator_vote", type: "dao_payout",
    title: `DAO payout #${id}`, summary: "", status: "approved", proposer: OTHER, createdAt: "2027-01-01T00:00:00Z",
    expiresAt: "2027-01-08T00:00:00Z", yesVotes: 4, noVotes: 0, yesWeight: 40, noWeight: 0, requiredYesVotes: 4,
    requiredYesWeight: 40, totalWeightSnapshot: 50, historyAvailable: false,
    arg: { contract_name: paid?.token ?? "currency", amount: paid?.amount ?? 5, to: paid?.to ?? ALICE },
    payload: {}, votes: Object.entries(weights).map(([voter, weight]) => ({
      proposalId: id, layer: "validator", voter, vote: "yes", weight
    })),
    payout: paid,
    viewer: viewer ? {
      account: viewer, eligible: false, hasVoted: true, vote: "yes", weight: weights[viewer] ?? 0, isProposer: false
    } : null,
    ...overrides[id]
  };
}

function answer(url: string, body: string | undefined): unknown {
  const { pathname, searchParams } = new URL(url, "http://console");
  const path = pathname.replace("/api/networks", "").replace("/local", "");
  const viewer = searchParams.get("account");
  if (path === "") return { networks: [{ id: "local", name: "Local Xian" }] };
  if (path === "/overview") {
    return {
      network: {}, chain: { chainId: "test-chain", latestHeight: 9, latestBlockTime: chainTime },
      activeValidators: 5, totalVotingWeight: 50, pendingProposals: 0, expiringSoon: 0, scheduledPatches: 0, governance: {}
    };
  }
  if (path === "/proposals") return { proposals: payouts.map((_, index) => proposal(index + 1, viewer)) };
  if (path.startsWith("/proposals/validator/")) return proposal(Number(path.split("/").at(-1)), viewer);
  if (path === "/treasury") return treasury;
  if (path.startsWith("/treasury/tokens/")) {
    const token = path.split("/").at(-1)!;
    return treasury.holdings.find((held) => held.token === token) ?? { token, symbol: null, balance: null };
  }
  if (path.startsWith("/recipients/")) return recipient === "unavailable" ? null : recipient;
  if (path === "/validators") return { active: [], candidates: [], inactive: [] };
  if (path === "/history") return { available: false, events: [] };
  if (path === "/simulate") return { status: 0, chi_used: 50, body };
  throw new Error(`unexpected request ${url}`);
}

beforeEach(() => {
  chainTime = "2027-01-02T10:00:00Z";
  payouts = [payout()];
  overrides = {};
  treasury = { waits: true, indexed: false, unlisted: 0, holdings: [{ token: "currency", symbol: "XIAN", balance: "10000000" }] };
  recipient = { kind: "account", known: true };
  refusal = null;
  unconfirmed = false;
  account = null;
  weights = { [ME]: 10, [OTHER]: 10 };
  sent.mockReset();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = answer(String(input), init?.body as string | undefined);
    return new Response(JSON.stringify(body), { status: body === null ? 502 : 200 });
  }));
  const provider = {
    on() {}, removeListener() {},
    async request({ method, params }: { method: string; params?: { intent: unknown }[] }) {
      const accounts = account ? [account] : [];
      if (method === "xian_getWalletInfo") {
        return { accounts, selectedAccount: account, chainId: "test-chain", capabilities: { expectedSender: true } };
      }
      if (method !== "xian_sendCall") return accounts;
      sent(params![0]!.intent);
      if (unconfirmed) return { submitted: true, admission: "accepted", finalized: false, txHash: "f00d" };
      return {
        submitted: true, admission: "accepted", finalized: true, txHash: "f00d",
        receipt: refusal ? { success: false, message: refusal } : { success: true }
      };
    }
  };
  vi.stubGlobal("xianProviders", [{ metadata: { id: "test", name: "Test" }, provider }]);
});

function open(path: string) {
  window.history.replaceState(null, "", path);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchInterval: false } } });
  return render(<QueryClientProvider client={client}><App /></QueryClientProvider>);
}

const panel = () => screen.findByRole("region", { name: "Payout" });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

describe("the overview", () => {
  it("leads with a waiting payout: amount, recipient, date and time left", async () => {
    open("/");
    expect(await screen.findByRole("heading", { name: "1 payout is waiting" })).toBeInTheDocument();
    const row = within(await screen.findByRole("list", { name: "Waiting payouts" })).getByRole("listitem");
    expect(row).toHaveTextContent("2 500 000 XIAN");
    expect(row).toHaveTextContent(ALICE);
    expect(row).toHaveTextContent("Can run in 6 d 2 h");
    expect(row).toHaveTextContent(new Date(DUE).toLocaleString(undefined, { timeZoneName: "short" }));
    expect(row).not.toHaveTextContent("You can cancel it");
  });

  it("marks a payout for those who can still cancel it, as it marks an open vote", async () => {
    account = ME;
    open("/");
    expect(await screen.findByText("You can cancel it")).toHaveClass("needs-vote");
    expect(screen.getAllByTitle("Payouts you can cancel")[0]).toHaveTextContent("1");
  });

  it("puts the payout that can run next first and says why a due one does not run", async () => {
    payouts = [
      payout({ payableAt: "2027-01-07T12:00:00Z", amount: 2 }), payout({ payableAt: "2027-01-01T12:00:00Z", amount: 1 }),
      payout({ payableAt: "2027-01-01T13:00:00Z", amount: 3, covered: null }),
      payout({ payableAt: "2027-01-01T14:00:00Z", amount: 4, covered: false }), payout({ status: "paid" })
    ];
    open("/");
    const rows = within(await screen.findByRole("list", { name: "Waiting payouts" })).getAllByRole("listitem");
    expect(rows.map((row) => row.querySelector("h3")!.textContent)).toEqual(["1 XIAN", "3 XIAN", "4 XIAN", "2 XIAN"]);
    expect(rows.map((row) => row.querySelector("strong")!.textContent)).toEqual([
      "Can run now", "Can run now", "Due, but the treasury holds too little", expect.stringContaining("Can run in 5 d")
    ]);
    // Each of them only once on the page.
    expect(screen.getAllByRole("link", { name: "DAO payout #5" })).toHaveLength(1);
    expect(screen.queryByRole("link", { name: "DAO payout #1" })).not.toBeInTheDocument();
  });

  it("counts by this device's clock until the node reports the one of the chain", async () => {
    chainTime = "";
    payouts = [payout({ payableAt: new Date(Date.now() + 5.02 * 86_400_000).toISOString() })];
    open("/");
    expect(await screen.findByText("Can run in 5 d")).toBeInTheDocument();
  });

  it("gives no date before the wait has started, and lists that payout last", async () => {
    payouts = [payout({ payableAt: null, amount: 7 }), payout({ payableAt: "2099-01-01T00:00:00Z", amount: 8 })];
    open("/");
    const rows = within(await screen.findByRole("list", { name: "Waiting payouts" })).getAllByRole("listitem");
    expect(rows.map((row) => row.querySelector("h3")!.textContent)).toEqual(["8 XIAN", "7 XIAN"]);
    expect(rows[1]).toHaveTextContent("The wait starts with the next block");
    expect(rows[1]).not.toHaveTextContent(/Can run|since|Invalid|—/);
  });

  it("does not count a finished payout among those somebody can cancel", async () => {
    account = ME;
    payouts = [payout({ status: "paid" }), payout({ status: "cancelled" })];
    open("/");
    await screen.findByText("Paid out");
    expect(screen.queryByTitle("Payouts you can cancel")).not.toBeInTheDocument();
  });

  it("no longer asks somebody who cancelled already", async () => {
    account = ME;
    payouts = [payout({ cancelledBy: [ME], cancelledWeight: 10 })];
    open("/");
    expect(await screen.findByText("You cancelled it")).toBeInTheDocument();
    expect(screen.queryByText("You can cancel it")).not.toBeInTheDocument();
  });

  it("names the payout and the vote when both wait", async () => {
    account = ME;
    payouts = [payout(), payout()];
    overrides[2] = { status: "pending", payout: null, expiresAt: "2099-01-01T00:00:00Z",
      viewer: { account: ME, eligible: true, hasVoted: false, vote: null, weight: 10, isProposer: false } };
    open("/");
    expect(await screen.findByRole("heading", { name: "1 payout is waiting, 1 proposal needs your vote" })).toBeInTheDocument();
    expect(screen.getByText("Needs your vote")).toBeInTheDocument();
  });

  it("does not list a payout that ran or was cancelled as waiting", async () => {
    payouts = [payout({ status: "paid" }), payout({ status: "cancelled" })];
    open("/");
    expect(await screen.findByRole("heading", { name: "No open votes right now" })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Waiting payouts" })).not.toBeInTheDocument();
    expect(screen.getByText("Paid out")).toBeInTheDocument();
    expect(screen.getByText("Payout cancelled")).toBeInTheDocument();
    expect(screen.queryByText("Approved")).not.toBeInTheDocument();
  });
});

describe("the proposal page", () => {
  it("offers to cancel but not to pay before the wait has started", async () => {
    account = ME;
    payouts = [payout({ payableAt: null })];
    open("/proposals/validator/1");
    expect(await screen.findByRole("button", { name: "Cancel payout" })).toBeInTheDocument();
    expect(screen.getByText(/The wait of seven days starts with the next block/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pay out" })).not.toBeInTheDocument();
  });

  it("says that an approved payout still waits and how much weight cancelled", async () => {
    payouts = [payout({ cancelledWeight: 10, cancelledBy: [OTHER] })];
    open("/proposals/validator/1");
    const card = await panel();
    expect(card).toHaveTextContent("Can run in 6 d 2 h");
    expect(card).toHaveTextContent("10 of 20 voting weight cancelled it");
    expect(card).toHaveTextContent(ALICE);
    expect(screen.getAllByText("Payout waiting").length).toBeGreaterThan(0);
    expect(screen.queryByText("Approved")).not.toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Pay out" })).not.toBeInTheDocument();
    expect(within(screen.getByRole("table")).getByText("cancelled the payout")).toBeInTheDocument();
  });

  it("offers no payout before it is due, not even to a validator", async () => {
    account = ME;
    open("/proposals/validator/1");
    expect(await screen.findByRole("button", { name: "Cancel payout" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pay out" })).not.toBeInTheDocument();
  });

  it("offers a due payout when nobody can say whether the treasury covers it", async () => {
    account = ME;
    chainTime = DUE;
    payouts = [payout({ covered: null })];
    open("/proposals/validator/1");
    expect(await screen.findByRole("button", { name: "Pay out" })).toBeInTheDocument();
    expect(screen.queryByText(/does not hold enough/)).not.toBeInTheDocument();
  });

  it("drops a question that was asked for another account", async () => {
    weights[OTHER] = 20;
    account = OTHER;
    open("/proposals/validator/1");
    await screen.findByText(/with your weight of 20/);
    const change = async (next: string, weight: number) => {
      account = next;
      fireEvent.click(screen.getByTitle(/Reconnect or switch account/));
      await screen.findByText(new RegExp(`with your weight of ${weight}`));
    };
    await change(ME, 10);
    press("Cancel payout");
    // This account was here before, so its view of the proposal is still at hand.
    account = OTHER;
    fireEvent.click(screen.getByTitle(/Reconnect or switch account/));
    await waitFor(() => expect(screen.queryByRole("group", { name: "Cancel this payout?" })).not.toBeInTheDocument());
    expect(sent).not.toHaveBeenCalled();
  });

  it("cancels only after a confirmation that names amount and recipient", async () => {
    account = ME;
    open("/proposals/validator/1");
    fireEvent.click(await screen.findByRole("button", { name: "Cancel payout" }));
    const question = screen.getByRole("group", { name: "Cancel this payout?" });
    expect(question).toHaveTextContent("2 500 000 XIAN");
    expect(question).toHaveTextContent(ALICE);
    expect(question).toHaveTextContent("Your weight of 10 counts. 10 more is needed after it.");
    expect(sent).not.toHaveBeenCalled();
    press("Go back");
    expect(screen.queryByRole("group", { name: "Cancel this payout?" })).not.toBeInTheDocument();

    press("Cancel payout");
    press("Yes, cancel it");
    await waitFor(() => expect(sent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      chainId: "test-chain", expectedSender: ME, contract: "dao", function: "cancel_payout", kwargs: { proposal_id: 1 }
    })));
  });

  it("says when this cancellation decides", async () => {
    account = ME;
    payouts = [payout({ cancelledWeight: 10, cancelledBy: [OTHER] })];
    open("/proposals/validator/1");
    fireEvent.click(await screen.findByRole("button", { name: "Cancel payout" }));
    expect(screen.getByRole("group", { name: "Cancel this payout?" }))
      .toHaveTextContent("With your weight of 10 the payout is cancelled for good.");
  });

  it("offers no cancellation to an account without a vote in it", async () => {
    account = "9".repeat(64);
    open("/proposals/validator/1");
    expect(await screen.findByText(/Only the validators of this vote can cancel it/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel payout" })).not.toBeInTheDocument();
  });

  it("lets anybody start a payout once the chain's clock says that it is due", async () => {
    account = "9".repeat(64);
    chainTime = DUE;
    open("/proposals/validator/1");
    fireEvent.click(await screen.findByRole("button", { name: "Pay out" }));
    const question = screen.getByRole("group", { name: "Pay out now?" });
    expect(question).toHaveTextContent("2 500 000 XIAN");
    expect(question).toHaveTextContent(ALICE);
    press("Yes, pay out");
    await waitFor(() => expect(sent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      contract: "dao", function: "pay", kwargs: { proposal_id: 1 }
    })));
  });

  it("offers a due payout to a visitor without a wallet", async () => {
    chainTime = DUE;
    open("/proposals/validator/1");
    expect(await screen.findByRole("button", { name: "Connect wallet to pay out" })).toBeInTheDocument();
  });

  it("does not offer a payout the treasury can't cover and says that it keeps waiting", async () => {
    account = ME;
    chainTime = DUE;
    payouts = [payout({ covered: false })];
    open("/proposals/validator/1");
    expect(await panel()).toHaveTextContent("The treasury does not hold enough XIAN. The payout keeps waiting until it does.");
    expect(await panel()).not.toHaveTextContent("Any account can start the payout");
    expect(screen.queryByRole("button", { name: "Pay out" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel payout" })).toBeInTheDocument();
  });

  it("warns early when the treasury holds too little for a payout that is not due yet", async () => {
    payouts = [payout({ covered: false })];
    open("/proposals/validator/1");
    expect(await panel()).toHaveTextContent("The treasury does not hold enough XIAN");
  });

  it.each([
    ["paid", "Paid out", "The payout has run."],
    ["cancelled", "Payout cancelled", "Nothing was paid."]
  ] as const)("shows a payout that is %s without any action", async (status, label, sentence) => {
    account = ME;
    chainTime = DUE;
    payouts = [payout({ status, cancelledWeight: status === "cancelled" ? 20 : 0 })];
    open("/proposals/validator/1");
    expect(await panel()).toHaveTextContent(sentence);
    expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /^(Pay|Cancel|Connect)/ })).not.toBeInTheDocument();
  });

  it("says that somebody else was faster, and not a raw error of the contract", async () => {
    account = ME;
    chainTime = DUE;
    refusal = "AssertionError('No waiting payout.')";
    open("/proposals/validator/1");
    fireEvent.click(await screen.findByRole("button", { name: "Pay out" }));
    payouts = [payout({ status: "paid" })];
    press("Yes, pay out");
    expect(await screen.findByText("The payout has run.")).toBeInTheDocument();
    expect(screen.getByText("Another account was faster. Your call changed nothing.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("claims nothing about a call without a receipt, because it may be the one that paid", async () => {
    account = ME;
    chainTime = DUE;
    unconfirmed = true;
    open("/proposals/validator/1");
    fireEvent.click(await screen.findByRole("button", { name: "Pay out" }));
    payouts = [payout({ status: "paid" })];
    press("Yes, pay out");
    expect(await screen.findByText("The payout has run.")).toBeInTheDocument();
    expect(screen.queryByText(/was faster/)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("calls a payout of a network without the wait paid on approval", async () => {
    payouts = [payout()];
    overrides[1] = { payout: null };
    open("/proposals/validator/1");
    expect(await screen.findByText(/was paid when the vote was approved/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Payout" })).not.toBeInTheDocument();
  });

  it("tells voters before the vote ends what they approve", async () => {
    overrides[1] = { status: "pending", payout: null, expiresAt: "2099-01-01T00:00:00Z" };
    recipient = { kind: "account", known: false };
    open("/proposals/validator/1");
    expect(await screen.findByText(/That is 25% of the XIAN in the treasury/)).toBeInTheDocument();
    expect(await screen.findByText(/No account is known at this address/)).toBeInTheDocument();
    expect(screen.getByText(/can run seven days after its approval/)).toBeInTheDocument();
  });
});

describe("the proposal list", () => {
  it("lists a waiting payout once, and finds it by its status and its plain amount", async () => {
    payouts = [payout(), payout({ status: "paid" })];
    overrides[1] = { title: "Treasury payout of 2\u202f500\u202f000 XIAN" };
    open("/proposals");
    expect(await screen.findByRole("heading", { name: "Payouts waiting" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    fireEvent.change(screen.getByRole("combobox", { name: "Status" }), { target: { value: "payout_waiting" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "2500000" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "2500001" } });
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });
});

describe("the treasury page", () => {
  it("shows what it holds, waiting payouts first, then the others", async () => {
    treasury.holdings.push({ token: "con_usd", symbol: "XIAN", balance: "7.5" });
    payouts = [payout({ status: "paid" }), payout({ status: "cancelled" }), payout({ token: "con_usd", amount: 3 })];
    open("/treasury");
    const holdings = await screen.findByRole("table", { name: "Holdings" });
    expect(within(holdings).getAllByRole("row").slice(1).map((row) => row.textContent)).toEqual([
      "XIAN10\u202f000\u202f000—", "con_usdcalls itself XIAN7.53"
    ]);
    expect(within(await screen.findByRole("list", { name: "Waiting payouts" })).getAllByRole("listitem")).toHaveLength(1);
    const earlier = screen.getByRole("table", { name: "Earlier payouts" });
    expect(within(earlier).getAllByRole("row")).toHaveLength(3);
    expect(within(earlier).getByText("Paid out")).toBeInTheDocument();
    expect(screen.getByText(/This node keeps no index/)).toBeInTheDocument();
  });

  it("says when more waits to be paid than the treasury holds", async () => {
    payouts = [payout({ amount: "9999999" }), payout({ amount: "1.5" }), payout({ status: "paid", amount: "7" })];
    open("/treasury");
    expect((await screen.findByText("more than it holds")).parentElement).toHaveTextContent("10 000 000.5");
  });

  it("is complete before the first payout", async () => {
    payouts = [];
    open("/treasury");
    expect(await screen.findByText("No payout is waiting.")).toBeInTheDocument();
    expect(screen.getByText("The treasury has not paid anything yet.")).toBeInTheDocument();
    expect(screen.getByText(/waits seven days/)).toBeInTheDocument();
  });

  it("shows an unreadable balance as unknown and says how an older network pays", async () => {
    treasury = { ...treasury, waits: false, holdings: [{ token: "currency", symbol: "XIAN", balance: null }] };
    payouts = [];
    open("/treasury");
    expect(await screen.findByText("unknown")).toBeInTheDocument();
    expect(screen.getByText(/pays as soon as a vote is approved/)).toBeInTheDocument();
    expect(screen.queryByText(/seven days/)).not.toBeInTheDocument();
  });
});

describe("proposing a payout", () => {
  const field = (name: RegExp) => screen.getByRole("textbox", { name });
  const submit = () => screen.getByRole("button", { name: "Submit with wallet" });

  async function draft(amount: string, to: string) {
    open("/new");
    fireEvent.change(await screen.findByRole("combobox", { name: "Vote type" }), { target: { value: "dao_payout" } });
    await screen.findByRole("option", { name: "XIAN" });
    fireEvent.change(field(/Amount/), { target: { value: amount } });
    fireEvent.change(field(/Recipient/), { target: { value: to } });
  }

  it("builds the call from token, amount and recipient, and shows the share of the treasury", async () => {
    await draft("1250000.5", ALICE);
    expect(await screen.findByText(/That is 12.5% of the XIAN in the treasury \(10 000 000\)/)).toBeInTheDocument();
    expect(screen.getByText(/can run seven days after its approval/)).toBeInTheDocument();
    await waitFor(() => expect(submit()).toBeEnabled());
    expect(JSON.parse(document.querySelector(".proposal-review > pre")!.textContent!)).toEqual({
      contract: "validators", function: "propose_vote",
      kwargs: { type_of_vote: "dao_payout", arg: { contract_name: "currency", amount: { __fixed__: "1250000.5" }, to: ALICE } }
    });
  });

  it("does not mention a wait on a network that pays at once", async () => {
    treasury.waits = false;
    await draft("5", ALICE);
    expect(await screen.findByText(/runs as soon as the vote is approved/)).toBeInTheDocument();
    expect(screen.queryByText(/seven days/)).not.toBeInTheDocument();
  });

  it("warns about more than the treasury holds", async () => {
    await draft("10000000.1", ALICE);
    expect(await screen.findByText(/The treasury holds only 10 000 000 XIAN. The payout would wait until/)).toBeInTheDocument();
    fireEvent.change(field(/Amount/), { target: { value: "10000000" } });
    expect(await screen.findByText(/That is 100% of the XIAN/)).toBeInTheDocument();
  });

  it("says that too large a payout fails where nothing waits", async () => {
    treasury.waits = false;
    await draft("10000000.1", ALICE);
    expect(await screen.findByText(/The treasury holds only 10 000 000 XIAN. The payout would fail/)).toBeInTheDocument();
  });

  it("waits for the check of the recipient before anything can be signed", async () => {
    let finish!: () => void;
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).includes("/recipients/")) await new Promise<void>((resolve) => { finish = resolve; });
      return original(input, init);
    });
    await draft("5", ALICE);
    expect(await screen.findByText(/Checking the recipient/)).toBeInTheDocument();
    expect(submit()).toBeDisabled();
    finish();
    await waitFor(() => expect(submit()).toBeEnabled());
  });

  it.each([
    [{ kind: "account", known: false }, ALICE, /No account is known at this address/, true],
    [{ kind: "account", known: false, old: true }, ALICE, /old address without new keys.*would be lost/, true],
    [{ kind: "contract", known: false }, "con_later", /Nobody has deployed con_later yet. Whoever does gets the payout/, true],
    [{ kind: "contract", known: false }, "alice", /No contract is called alice/, false],
    ["unavailable", ALICE, /The recipient could not be checked/, true]
  ] as const)("judges a recipient the node does not know (%j, %s)", async (check, to, message, allowed) => {
    recipient = check as typeof recipient;
    await draft("5", to);
    expect(await screen.findByText(message)).toBeInTheDocument();
    if (allowed) await waitFor(() => expect(submit()).toBeEnabled());
    else expect(submit()).toBeDisabled();
  });

  it.each([
    ["0x" + "a".repeat(64)], ["Alice"], ["a".repeat(30) + " " + "a".repeat(34)], ["1".repeat(63)], ["dao"]
  ])("refuses %s as a recipient", async (to) => {
    await draft("5", to);
    expect(await screen.findByText(/Recipient must be|can't pay itself/)).toBeInTheDocument();
    expect(submit()).toBeDisabled();
  });

  it("writes an address in its one canonical spelling", async () => {
    await draft("5", ` ${ALICE.toUpperCase()} `);
    await waitFor(() => expect(document.querySelector(".proposal-review > pre")).toHaveTextContent(ALICE));
  });

  it("warns voters about a recipient that no form of this site would have allowed", async () => {
    payouts = [payout({ to: ALICE.toUpperCase() })];
    overrides[1] = { status: "pending", payout: null, expiresAt: "2099-01-01T00:00:00Z" };
    open("/proposals/validator/1");
    expect(await screen.findByText(/neither an address nor the name of a contract/)).toBeInTheDocument();
  });

  it("takes a token that the list does not have", async () => {
    await draft("5", ALICE);
    fireEvent.change(screen.getByRole("combobox", { name: /Token/ }), { target: { value: "" } });
    // A name that begins like a token of the list must not end the typing.
    fireEvent.change(field(/Contract of the token/), { target: { value: "currency" } });
    fireEvent.change(field(/Contract of the token/), { target: { value: "con_other" } });
    expect(screen.getByRole("combobox", { name: /Token/ })).toHaveValue("");
    expect(await screen.findByText(/What the treasury holds of con_other can't be read/)).toBeInTheDocument();
    expect(document.querySelector(".proposal-review > pre")).toHaveTextContent('"contract_name": "con_other"');
  });
});
