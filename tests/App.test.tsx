import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/client/App";
import { RECOVERY_VOTE_TYPES } from "../src/client/validatorVote";
import { computeStatePatchBundleHash, parseStatePatchBundle } from "../src/shared/statePatchHash";

function openView(name: string) {
  const navigation = screen.getByRole("navigation", { name: "Main" });
  fireEvent.click(within(navigation).getByRole("link", { name }));
}

function newProposal(kind: RegExp = /Validator governance/) {
  renderApp("/new");
  fireEvent.click(screen.getByRole("radio", { name: kind }));
}

function renderApp(path = "/") {
  window.history.replaceState(null, "", path);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchInterval: false } }
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>,
  );
}

describe("App", () => {
  it("offers every proposal status as a filter", async () => {
    renderApp("/proposals");
    const all = await screen.findByRole("option", { name: "All statuses" });
    const options = [...(all.parentElement as HTMLSelectElement).options].map((o) => o.value);
    expect(options).toEqual(["all", "pending", "approved", "executed", "scheduled", "applied",
      "cancelled", "refused", "rejected", "expired", "payout_waiting", "paid", "payout_cancelled"]);
  });

  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/networks") {
          return json({ networks: [{ id: "local", name: "Local Xian" }] });
        }
        if (url === "/api/networks/local/overview") {
          return json({
            network: { id: "local", name: "Local Xian" },
            chain: {
              chainId: "test-chain",
              latestHeight: 100,
              catchingUp: false,
              nodeMoniker: "node"
            },
            activeValidators: 2,
            totalVotingWeight: 20,
            pendingProposals: 1,
            expiringSoon: 0,
            scheduledPatches: 0,
            governance: {
              minPatchDelayBlocks: 20,
              emergencyPatchDelayBlocks: 5,
              minUpgradeDelayBlocks: 50,
              emergencyUpgradeDelayBlocks: 10
            }
          });
        }
        if (url === "/api/networks/local/proposals") {
          return json({
            proposals: [
              {
                networkId: "local",
                layer: "validator",
                proposalId: 1,
                kind: "validator_vote",
                type: "topic_vote",
                title: "topic vote",
                summary: "topic vote",
                status: "pending",
                yesVotes: 1,
                noVotes: 0,
                yesWeight: 10,
                noWeight: 0,
                requiredYesVotes: 2,
                requiredYesWeight: 20,
                totalWeightSnapshot: 20,
                historyAvailable: true,
                eventCount: 1,
                lastTxHash: "abc123",
                lastBlockHeight: 101
              }
            ]
          });
        }
        if (url === "/api/networks/local/history") {
          return json({
            available: true,
            events: [
              {
                id: 1,
                layer: "validator",
                proposalId: 1,
                contract: "validators",
                event: "ValidatorProposalVoted",
                title: "Vote cast #1",
                txHash: "abc123",
                blockHeight: 101,
                createdAt: "2026-01-01T00:00:00Z",
                actor: "abc",
                data: { proposal_id: 1, voter: "abc", vote: "yes" }
              }
            ]
          });
        }
        if (url === "/api/networks/local/proposals/validator/1") {
          return json({
            networkId: "local",
            layer: "validator",
            proposalId: 1,
            kind: "validator_vote",
            type: "topic_vote",
            title: "topic vote",
            summary: "topic vote",
            status: "pending",
            yesVotes: 1,
            noVotes: 0,
            yesWeight: 10,
            noWeight: 0,
            requiredYesVotes: 2,
            requiredYesWeight: 20,
            totalWeightSnapshot: 20,
            uri: "https://github.com/xian-network/governance/discussions/1",
            arg: { topic: "topic vote" },
            payload: { arg: { topic: "topic vote" }, type: "topic_vote", voters: ["abc"], yes_weight: 10 },
            votes: [
              {
                proposalId: 1,
                layer: "validator",
                voter: "abc",
                vote: "yes",
                weight: 10,
                txHash: "abc123",
                blockHeight: 101,
                votedAt: "2026-01-01T00:00:00Z"
              }
            ],
            timeline: [
              {
                id: 1,
                layer: "validator",
                proposalId: 1,
                contract: "validators",
                event: "ValidatorProposalVoted",
                title: "Vote cast #1",
                txHash: "abc123",
                blockHeight: 101,
                createdAt: "2026-01-01T00:00:00Z",
                actor: "abc",
                data: { proposal_id: 1, voter: "abc", vote: "yes" }
              }
            ],
            historyAvailable: true,
            eventCount: 1
          });
        }
        if (url === "/api/networks/local/validators") {
          return json({
            active: [
              {
                account: "node-active",
                moniker: "active-validator",
                status: "active",
                active: true,
                power: 10,
                totalBond: 1500,
                pendingUnbondCount: 0
              }
            ],
            candidates: [
              {
                account: "node-candidate",
                moniker: "candidate-validator",
                status: "approved",
                active: false,
                power: 0,
                totalBond: 1200,
                selectionEligibleAtLastRebalance: true,
                lastRebalanceEpoch: 12,
                eligibleAtEpoch: 12
              }
            ],
            inactive: [
              {
                account: "node-retired",
                moniker: "retired-validator",
                status: "withdrawn",
                active: false,
                power: 0,
                totalBond: 0,
                totalSlashed: 25,
                pendingUnbondCount: 2,
                pendingUnbondTotal: 500,
                nextUnbondUnlockAt: "2026-01-09T00:00:00Z",
                lastEvidenceId: "evidence-77",
                lastEvidenceType: "DUPLICATE_VOTE",
                lastEvidenceHeight: 77
              }
            ]
          });
        }
        if (url === "/api/networks/local/policy") {
          return json({
            membership: { selection_mode: "manual", manual_override_enabled: true, min_self_bond: 100000, tiers: { a: 1 }, unset: null, downtime_jail_blocks: 500, downtime_slash_bps: 0 },
            governance: {},
            registrationFee: 1000,
            voteTypes: [...RECOVERY_VOTE_TYPES, "topic_vote"],
            recoveryVoteTypes: RECOVERY_VOTE_TYPES
          });
        }
        if (url === "/api/networks/local/state-patches") {
          return json({ patches: [] });
        }
        return json({}, 404);
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("opens on what can be voted on, the network, and recent activity", async () => {
    renderApp();

    expect(await screen.findByRole("heading", { name: "1 proposal is open for voting" })).toBeInTheDocument();
    expect(await screen.findByText("Latest block")).toBeInTheDocument();
    expect(screen.getByText("Active validators").parentElement).toHaveTextContent("2");
    expect(await screen.findByRole("link", { name: "Vote cast #1" })).toHaveAttribute("href", "/proposals/validator/1");

    fireEvent.click(screen.getByRole("link", { name: "topic vote" }));
    expect(await screen.findByRole("link", { name: /open reference/i })).toHaveAttribute(
      "href",
      "https://github.com/xian-network/governance/discussions/1",
    );
    expect(window.location.pathname).toBe("/proposals/validator/1");
    expect(screen.getByRole("heading", { name: "Timeline" })).toBeInTheDocument();
  });

  it("opens a shared proposal link on its standing, contents and votes", async () => {
    renderApp("/proposals/validator/1");

    const ballot = await screen.findByRole("complementary", { name: "Ballot" });
    expect(ballot).toHaveTextContent("10 of 20 needed");
    expect(within(ballot).getByRole("img", { name: "10 yes and 0 no of 20 voting weight, 20 needed" })).toBeInTheDocument();
    expect(within(ballot).getByRole("button", { name: "Connect wallet to vote" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "topic vote" })).toBeInTheDocument();
    expect(screen.getByText("Topic").parentElement).toHaveTextContent("topic vote");
    expect(screen.queryByText("Yes weight")).not.toBeInTheDocument();
    expect(document.title).toBe("Proposal #1 | Xian Governance");
  });

  it("tells who did what and in which block", async () => {
    renderApp("/proposals/validator/1");
    const event = (await screen.findByText("Vote cast #1")).closest("li");
    expect(event).toHaveTextContent("abc");
    expect(event).toHaveTextContent("Block 101");
  });

  it.each([
    [false, "This node keeps no event history."],
    [true, "No events are recorded for this proposal yet."]
  ])("explains an empty timeline (history available: %s)", async (historyAvailable, message) => {
    changeResponse("/proposals/validator/1", (proposal) => ({ ...proposal, historyAvailable, timeline: [] }));
    renderApp("/proposals/validator/1");
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it("explains why a validator is jailed", async () => {
    changeResponse("/validators", (registry) => ({
      ...registry, active: [{ ...registry.active[0], jailed: true, jailReason: "double signing" }]
    }));
    renderApp("/validators/node-active");
    expect((await screen.findByText("Jail reason")).parentElement).toHaveTextContent("double signing");
    expect(screen.getByText("Last evidence").parentElement).toHaveTextContent("—");
  });

  it("shows the locked bonus of a first validator with its date", async () => {
    changeResponse("/validators", (registry) => ({
      ...registry,
      active: [{ ...registry.active[0], lockedBonus: "500000", lockedBonusUntil: "2027-11-15T00:00:00Z" }]
    }));
    renderApp("/validators/node-active");
    const bonus = (await screen.findByText("Locked bonus")).parentElement;
    expect(bonus).toHaveTextContent(/500.?000 until .*2027/);
  });

  it.each([0, "0", null])("shows no bonus for %s", async (lockedBonus) => {
    changeResponse("/validators", (registry) => ({
      ...registry, active: [{ ...registry.active[0], lockedBonus }]
    }));
    renderApp("/validators/node-active");
    expect(await screen.findByText("Self bond")).toBeInTheDocument();
    expect(screen.queryByText("Locked bonus")).toBeNull();
  });

  it("explains a validator link that leads nowhere", async () => {
    renderApp("/validators/unknown");
    expect(await screen.findByText("No validator is registered for this account.")).toBeInTheDocument();
  });

  it("reports a validator page that the node did not answer", async () => {
    changeResponse("/validators", () => ({}), 502);
    renderApp("/validators/node-active");
    expect(await screen.findByRole("alert")).toHaveTextContent("Validator list unavailable.");
  });

  it("offers the argument JSON of a vote type without fixed fields", () => {
    const submit = openTemplate(/Validator governance/);
    fireEvent.change(screen.getByRole("combobox", { name: "Vote type" }), { target: { value: "chi_cost_change" } });
    expect(screen.getByRole("textbox", { name: "Argument JSON" })).toHaveValue("500");
    fill("Argument JSON", "750");
    expect(submit).toBeEnabled();
    expect(previewedCall()).toEqual({
      contract: "validators", function: "propose_vote", kwargs: { type_of_vote: "chi_cost_change", arg: 750 }
    });
  });

  it("explains a proposal link that leads nowhere", async () => {
    renderApp("/proposals/protocol/99");
    expect(await screen.findByRole("alert")).toHaveTextContent("Protocol proposal #99 could not be loaded");
  });

  it("keeps the list filters when returning from a proposal", async () => {
    renderApp("/proposals");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "topic" } });
    fireEvent.click(await screen.findByRole("link", { name: "topic vote" }));
    await screen.findByRole("complementary", { name: "Ballot" });

    fireEvent.click(within(screen.getByRole("main")).getByRole("link", { name: "Proposals" }));
    expect(screen.getByRole("searchbox")).toHaveValue("topic");

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nothing like it" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByRole("link", { name: "topic vote" })).toBeInTheDocument();
  });

  it("leaves modified clicks to the browser", async () => {
    renderApp();
    fireEvent.click(await screen.findByRole("link", { name: "topic vote" }), { metaKey: true });
    expect(window.location.pathname).toBe("/");
  });

  it("filters validators by what needs attention", async () => {
    renderApp("/validators");
    fireEvent.click(await screen.findByRole("button", { name: "Slash history 1" }));
    expect(screen.getByText("retired-validator")).toBeInTheDocument();
    expect(screen.queryByText("active-validator")).not.toBeInTheDocument();
    expect(screen.getByText("No active validators match this filter.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Slash history 1" }));
    expect(screen.getByText("active-validator")).toBeInTheDocument();
  });

  describe("state patches", () => {
    const BUNDLE = '{"version":1,"patch_id":"fix","activation_height":150,"changes":[{"key":"con_a.b","value":1}]}';
    const BUNDLE_HASH = computeStatePatchBundleHash(parseStatePatchBundle(BUNDLE));

    beforeEach(() => {
      changeResponse("/state-patches", () => ({
        patches: [
          { patchId: "fix", proposalId: 7, status: "approved", summary: "Fix balances", bundleHash: BUNDLE_HASH, activationHeight: 150 },
          { patchId: "later", proposalId: 8, status: "approved", activationHeight: 400 },
          { patchId: "done", proposalId: 2, status: "applied", activationHeight: 50, appliedBlockHeight: 50,
            appliedAtNanos: "1760000000000000000", appliedBlockHash: "beef", executionHash: "cafe" }
        ]
      }));
    });

    it("counts down to the next scheduled patch", async () => {
      renderApp();
      expect(await screen.findByText("next in 50 blocks")).toBeInTheDocument();
    });

    it("lists patches with the blocks left until activation", async () => {
      renderApp("/patches");
      const row = (await screen.findByRole("link", { name: "Fix balances" })).closest("tr");
      expect(row).toHaveTextContent("Approved");
      await waitFor(() => expect(row).toHaveTextContent("Block 150 in 50 blocks"));
      expect(screen.getByRole("link", { name: "done" }).closest("tr")).toHaveTextContent(/Block 50$/);
    });

    it("compares a pasted bundle with the approved one", async () => {
      renderApp("/patches/fix");
      expect(await screen.findByRole("link", { name: "Protocol proposal #7" })).toHaveAttribute("href", "/proposals/protocol/7");
      const paste = (value: string) =>
        fireEvent.change(screen.getByRole("textbox", { name: "State patch bundle JSON" }), { target: { value } });
      paste(BUNDLE);
      expect(screen.getByText("This is the approved bundle.")).toBeInTheDocument();
      paste(BUNDLE.replace('"value":1', '"value":2'));
      expect(screen.getByText("This is not the approved bundle.")).toBeInTheDocument();
      paste("{");
      expect(screen.queryByText(/approved bundle\./)).not.toBeInTheDocument();
      paste("");
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    });

    it("does not call a bundle approved before the vote has passed", async () => {
      changeResponse("/state-patches", () => ({
        patches: [{ patchId: "fix", proposalId: 7, status: "proposed", bundleHash: BUNDLE_HASH, activationHeight: 150 }]
      }));
      renderApp("/patches/fix");
      fireEvent.change(await screen.findByRole("textbox", { name: "State patch bundle JSON" }), { target: { value: BUNDLE } });
      expect(screen.getByText("This is the proposed bundle.")).toBeInTheDocument();
      expect(screen.queryByText(/validators approved/)).not.toBeInTheDocument();
    });

    it("computes a hash without a patch to compare against", async () => {
      renderApp("/patches");
      fireEvent.change(screen.getByRole("textbox", { name: "State patch bundle JSON" }), { target: { value: BUNDLE } });
      expect(screen.getByText(BUNDLE_HASH)).toBeInTheDocument();
    });

    it("shows how an applied patch was executed", async () => {
      renderApp("/patches/done");
      expect(await screen.findByText("Execution hash")).toBeInTheDocument();
      expect(screen.getByText("Applied in block").parentElement).toHaveTextContent("50");
      expect(screen.getByText("Applied block hash").parentElement).toHaveTextContent("beef");
    });

    it("says so when no patch has the id", async () => {
      renderApp("/patches/missing");
      expect(await screen.findByText("No state patch has this id.")).toBeInTheDocument();
    });
  });

  it.each([
    ["/patches", "/state-patches", "State patches could not be loaded"],
    ["/patches/fix", "/state-patches", "State patches could not be loaded"],
    ["/rules", "/policy", "The rules could not be loaded"],
    ["/proposals", "/proposals", "Proposals could not be loaded"]
  ])("reports on %s that the node did not answer", async (path, resource, message) => {
    changeResponse(resource, () => ({}), 502);
    renderApp(path);
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
  });

  describe("with a validator's wallet", () => {
    let recorded: "yes" | "no" | null;
    const sent = vi.fn();

    beforeEach(() => {
      recorded = null;
      sent.mockClear();
      const original = vi.mocked(fetch).getMockImplementation()!;
      const viewer = () => ({
        account: "node-active", eligible: recorded === null, hasVoted: recorded !== null,
        vote: recorded, weight: 10, isProposer: false
      });
      vi.mocked(fetch).mockImplementation(async (input, init) => {
        const [path, query] = String(input).split("?");
        const response = await original(path!, init);
        if (!query) return response;
        const body = await response.json();
        return json(body.proposals
          ? { proposals: body.proposals.map((proposal: object) => ({ ...proposal, viewer: viewer() })) }
          : { ...body, viewer: viewer() });
      });
      let accounts = ["node-active"];
      const provider = {
        on() {}, removeListener() {},
        async request({ method, params }: { method: string; params?: { intent: { kwargs: Record<string, unknown> } }[] }) {
          if (method === "xian_disconnect") accounts = [];
          if (method === "xian_getWalletInfo") {
            return { accounts, selectedAccount: accounts[0], chainId: "test-chain",
              capabilities: { expectedSender: true } };
          }
          if (method !== "xian_sendCall") return accounts;
          const { intent } = params![0]!;
          await sent(intent);
          if (intent.kwargs.vote) recorded = intent.kwargs.vote as "yes" | "no";
          return { submitted: true, admission: "accepted", finalized: true, txHash: "f00d", receipt: { success: true } };
        }
      };
      vi.stubGlobal("xianProviders", [{ metadata: { id: "test", name: "Test" }, provider }]);
    });

    it("leads from the queue to a recorded vote", async () => {
      renderApp();
      expect(await screen.findByRole("heading", { name: "1 proposal needs your vote" })).toBeInTheDocument();
      expect(await screen.findByText("You vote as active-validator with 10 of 20 voting weight.")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("link", { name: "topic vote" }));
      fireEvent.click(await screen.findByRole("button", { name: "Vote no" }));

      await screen.findByText("Voted");
      expect(screen.queryByText(/You can vote/)).not.toBeInTheDocument();
      expect(screen.getByText(/You voted/)).toHaveTextContent("You voted no (weight 10).");
      expect(sent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        contract: "validators", function: "vote", kwargs: { proposal_id: 1, vote: "no" }
      }));
      expect(screen.queryByRole("button", { name: /^Vote/ })).not.toBeInTheDocument();
      openView("Overview");
      expect(await screen.findByRole("heading", { name: "Nothing is waiting for your vote" })).toBeInTheDocument();
    });

    it("disconnects the wallet", async () => {
      renderApp();
      await screen.findByRole("button", { name: "active-validator" });
      fireEvent.click(screen.getByRole("button", { name: "Disconnect wallet" }));

      expect(await screen.findByRole("button", { name: "Connect wallet" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Disconnect wallet" })).not.toBeInTheDocument();
    });

    it("closes a vote that ended without a decision", async () => {
      changeResponse("/proposals/validator/1", (proposal) => ({ ...proposal, expiresAt: "2026-01-02T00:00:00Z" }));
      renderApp("/proposals/validator/1");
      await screen.findByRole("button", { name: "active-validator" });
      fireEvent.click(await screen.findByRole("button", { name: "Mark expired" }));
      expect(await screen.findByText("Marked as expired")).toBeInTheDocument();
      expect(sent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        contract: "validators", function: "expire_vote", kwargs: { proposal_id: 1 }
      }));
    });

    it.each(["edit", "leave"])("preserves later work when a proposal is confirmed after I %s", async action => {
      let confirm!: () => void;
      sent.mockImplementationOnce(() => new Promise<void>(resolve => { confirm = resolve; }));
      newProposal();
      const topic = screen.getByRole("textbox", { name: /topic/i });
      fireEvent.change(topic, { target: { value: "first idea" } });
      await screen.findByRole("button", { name: "active-validator" });
      fireEvent.click(screen.getByRole("button", { name: "Submit with wallet" }));
      await waitFor(() => expect(sent).toHaveBeenCalledOnce());

      if (action === "edit") fireEvent.change(topic, { target: { value: "second idea" } });
      else openView("Overview");
      confirm();

      expect(await screen.findByText("Transaction f00d")).toBeInTheDocument();
      if (action === "edit") expect(screen.getByRole("textbox", { name: /topic/i })).toHaveValue("second idea");
      else expect(window.location.pathname).toBe("/");
    });

    it("keeps a wallet refusal with the proposal it concerns", async () => {
      sent.mockRejectedValueOnce(new Error("user rejected the request"));
      newProposal();
      const topic = screen.getByRole("textbox", { name: /topic/i });
      fireEvent.change(topic, { target: { value: "first idea" } });
      await screen.findByRole("button", { name: "active-validator" });
      fireEvent.click(screen.getByRole("button", { name: "Submit with wallet" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("You declined this in your wallet.");
      fireEvent.change(topic, { target: { value: "second idea" } });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("confirms a submitted proposal on the proposal list", async () => {
      newProposal();
      fireEvent.change(screen.getByRole("textbox", { name: /topic/i }), { target: { value: "new idea" } });
      await screen.findByRole("button", { name: "active-validator" });
      fireEvent.click(screen.getByRole("button", { name: "Submit with wallet" }));

      expect(await screen.findByText("Proposal submitted")).toBeInTheDocument();
      expect(screen.getByText("Transaction f00d")).toBeInTheDocument();
      expect(window.location.pathname).toBe("/proposals");
    });
  });

  it("shows a single network without offering a choice", async () => {
    renderApp();

    expect(await screen.findByText("Local Xian", { selector: "strong" })).toBeVisible();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("offers a labeled network picker when multiple networks are configured", async () => {
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      String(input) === "/api/networks"
        ? json({ networks: [{ id: "local", name: "Local Xian" }, { id: "second", name: "Second Xian" }] })
        : original(input, init));
    renderApp();

    const picker = await screen.findByRole("combobox", { name: "Network" });
    expect(picker).toHaveValue("local");
    fireEvent.change(picker, { target: { value: "second" } });
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith("/api/networks/second/overview");
    });
  });

  it("reports an unavailable registry instead of presenting successful empty validator tables", async () => {
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      String(input) === "/api/networks/local/validators"
        ? json({ error: "upstream chain request failed" }, 502)
        : original(input, init));
    renderApp();

    openView("Validators");

    expect(await screen.findByRole("alert")).toHaveTextContent("Validator list unavailable");
    expect(screen.getByRole("alert")).toHaveTextContent("The node could not provide a complete registry");
    expect(screen.queryByText("No active validators.")).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Show only" })).not.toBeInTheDocument();
  });

  it("renders a legitimate empty registry without an unavailable notice", async () => {
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      String(input) === "/api/networks/local/validators"
        ? json({ active: [], candidates: [], inactive: [] })
        : original(input, init));
    renderApp();

    openView("Validators");

    expect(await screen.findByText("No active validators.")).toBeInTheDocument();
    expect(screen.getByText("No candidates.")).toBeInTheDocument();
    expect(screen.getByText("No exited validators.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("marks retained validator records stale when a registry refresh fails", async () => {
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      String(input) === "/api/networks/local/validators"
        ? json({ error: "upstream chain request failed" }, 502)
        : original(input, init));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(["validators", "local"], {
      active: [{ account: "cached-node", moniker: "cached-validator", active: true, power: 10 }],
      candidates: [], inactive: [],
    });
    render(<QueryClientProvider client={queryClient}><App /></QueryClientProvider>);

    openView("Validators");

    expect(await screen.findByRole("alert")).toHaveTextContent("Showing previously loaded records");
    expect(screen.getByText("cached-validator")).toBeInTheDocument();
  });

  it("shows actionable validator lifecycle, evidence, and unbond state", async () => {
    renderApp();

    openView("Validators");
    expect(await screen.findByRole("heading", { name: "Exited" })).toBeInTheDocument();
    expect(await screen.findByText("retired-validator")).toBeInTheDocument();
    expect(screen.getByText("Eligible at rebalance")).toBeInTheDocument();

    fireEvent.click(screen.getByText("retired-validator"));
    expect(await screen.findByText("Operator next step")).toBeInTheDocument();
    expect(screen.getByText("Pending unbond total")).toBeInTheDocument();
    expect(screen.getByText(/DUPLICATE_VOTE \/ evidence-77/)).toBeInTheDocument();
    expect(screen.getByText("Evidence height")).toBeInTheDocument();
  });

  it.each([0, 2])("distinguishes pending time anchors from no unbonds (count %s)", async (count) => {
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const response = await originalFetch(input);
      if (String(input) !== "/api/networks/local/validators") return response;
      const payload = await response.json();
      payload.inactive[0].pendingUnbondCount = count;
      payload.inactive[0].nextUnbondUnlockAt = null;
      return json(payload);
    }));
    renderApp();
    openView("Validators");
    fireEvent.click(await screen.findByText("retired-validator"));
    if (count > 0) {
      expect(screen.getByText("Awaiting time anchor")).toBeInTheDocument();
      expect(screen.getByText(/wait for a later finalized block/i)).toBeInTheDocument();
      expect(screen.queryByText(/claim them after/i)).not.toBeInTheDocument();
    } else {
      expect(screen.queryByText("Awaiting time anchor")).not.toBeInTheDocument();
    }
  });

  it("shows a simulated proposal revert as a failure", async () => {
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/networks/local/simulate") {
        return json({ status: 1, result: "Only a validator may propose this vote." });
      }
      return originalFetch(input);
    }));

    newProposal();
    fireEvent.change(screen.getByRole("textbox", { name: /topic/i }), {
      target: { value: "test proposal" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Simulate" }));
    expect(await screen.findByText("Only a validator may propose this vote.")).toBeInTheDocument();
    expect(screen.queryByText("Simulation passed")).not.toBeInTheDocument();
  });

  it("only displays a successful simulation for the call that was simulated", async () => {
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/networks/local/simulate") {
        return json({ status: 0, chi_used: 100 });
      }
      return originalFetch(input);
    }));

    newProposal();
    const topic = screen.getByRole("textbox", { name: /topic/i });
    fireEvent.change(topic, { target: { value: "first proposal" } });
    fireEvent.click(screen.getByRole("button", { name: "Simulate" }));
    expect(await screen.findByText("Simulation passed")).toBeInTheDocument();

    fireEvent.change(topic, { target: { value: "different proposal" } });
    expect(screen.queryByText("Simulation passed")).not.toBeInTheDocument();
  });

  it("cannot submit a prior hash after editing a source patch comment", () => {
    newProposal(/State patch/);
    const input = screen.getByRole("textbox", { name: /Compute hash from bundle JSON/ });
    const compute = screen.getByRole("button", { name: "Compute & use bundle hash" });
    const submit = screen.getByRole("button", { name: "Submit with wallet" });
    const paste = (comment: unknown) => fireEvent.change(input, {target: {value: JSON.stringify({
      version: 1, patch_id: "new-patch", activation_height: 500,
      changes: [{key: "con_demo.__source__", value: "@export\ndef check():\n    return 17\n", comment}]
    })}});
    paste("update");
    expect(screen.getByText(/Compute the hash for the current bundle/)).toBeInTheDocument();
    expect(submit).toBeDisabled();
    fireEvent.click(compute);
    expect(submit).toBeEnabled();
    paste({b: 2, a: 1});
    expect(submit).toBeDisabled();
    fireEvent.click(compute);
    expect(screen.getByText(/source patch comment/i)).toBeInTheDocument();
    expect(submit).toBeDisabled();
    paste("");
    fireEvent.click(compute);
    expect(submit).toBeEnabled();
    const hash = screen.getByRole("textbox", { name: "Bundle hash" });
    fireEvent.change(hash, {target: {value: "a".repeat(64)}});
    expect(submit).toBeDisabled();
    fireEvent.change(input, {target: {value: ""}});
    expect(submit).toBeEnabled();
  });

  it("keeps a computed state patch hash tied to the bundle's id and exact activation height", async () => {
    newProposal(/State patch/);
    const patchId = screen.getByRole("textbox", { name: "Patch id" });
    const height = screen.getByRole("textbox", { name: "Activation height" });
    fireEvent.change(patchId, { target: { value: "previous-patch" } });
    fireEvent.change(height, { target: { value: "200" } });
    fireEvent.change(screen.getByRole("textbox", { name: /Compute hash from bundle JSON/ }), {
      target: {
        value: '{"version":1,"patch_id":"new-patch","activation_height":9007199254740991,"changes":[{"key":"con_test.value","value":2}]}',
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Compute & use bundle hash" }));

    expect(patchId).toHaveValue("new-patch");
    expect(height).toHaveValue("9007199254740991");
    const submit = screen.getByRole("button", { name: "Submit with wallet" });
    expect(submit).toBeEnabled();

    fireEvent.change(height, { target: { value: "9007199254740990" } });
    expect(screen.getByText(/must match the bundle used to compute this hash/)).toBeInTheDocument();
    expect(submit).toBeDisabled();
  });

  it.each([[false, 120, 121], [true, 105, 106]])(
    "requires a patch height based on the next block when emergency is %s",
    async (emergency, tooSoon, earliest) => {
      newProposal(/State patch/);
      await screen.findByText(/Earliest activation height/);
      if (emergency) fireEvent.click(screen.getByRole("checkbox", { name: "Emergency threshold" }));
      fireEvent.change(screen.getByRole("textbox", { name: "Patch id" }), { target: { value: "patch" } });
      fireEvent.change(screen.getByRole("textbox", { name: "Bundle hash" }), { target: { value: "a".repeat(64) } });
      const height = screen.getByRole("textbox", { name: "Activation height" });
      const submit = screen.getByRole("button", { name: "Submit with wallet" });

      fireEvent.change(height, { target: { value: String(tooSoon) } });
      expect(submit).toBeDisabled();
      fireEvent.change(height, { target: { value: String(earliest) } });
      expect(submit).toBeEnabled();
    },
  );

  const COMPONENTS = {
    execution_revision: "xvm-execution-24",
    gas_schedule: "xvm-gas-2",
    bytecode_version: "xvm-1",
    set_codec: "set-1",
    compiler_admission_revision: "12",
    tx_admission_revision: "tx-1",
    account_authorization_revision: "account-1",
    state_root: "xian-state-root-v4"
  };

  function openTemplate(name: RegExp) {
    newProposal(name);
    return screen.getByRole("button", { name: "Submit with wallet" });
  }

  function fill(name: string | RegExp, value: string) {
    fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });
  }

  function previewedCall() {
    return JSON.parse(document.querySelector(".proposal-review pre")!.textContent!);
  }

  it.each([[false, 150, 151], [true, 110, 111]])(
    "builds a protocol upgrade from the next block and upgrade delay when emergency is %s",
    async (emergency, tooSoon, earliest) => {
      const submit = openTemplate(/Protocol upgrade/);
      await screen.findByText(/Earliest activation height/);
      if (emergency) fireEvent.click(screen.getByRole("checkbox", { name: "Emergency threshold" }));
      fill("Protocol number", "2");
      fill(/Components JSON/, JSON.stringify(COMPONENTS));
      fill("Summary", "Release 0.6");
      fill("URI", "https://example.org/release");

      fill("Activation height", String(tooSoon));
      expect(submit).toBeDisabled();
      expect(screen.getByText(`Activation height must be ≥ ${earliest}.`)).toBeInTheDocument();
      fill("Activation height", String(earliest));
      expect(submit).toBeEnabled();
      expect(previewedCall()).toEqual({
        contract: "governance",
        function: "propose_protocol_upgrade",
        kwargs: {
          protocol: 2,
          components: COMPONENTS,
          activation_height: earliest,
          summary: "Release 0.6",
          uri: "https://example.org/release",
          emergency
        }
      });
    },
  );

  it("builds a cancellation for a scheduled protocol", () => {
    const submit = openTemplate(/Upgrade cancellation/);
    expect(submit).toBeDisabled();
    fill("Protocol number", "3");
    fill("Summary", "Found a fault");
    fireEvent.click(screen.getByRole("checkbox", { name: "Emergency threshold" }));
    expect(submit).toBeEnabled();
    expect(previewedCall()).toEqual({
      contract: "governance",
      function: "propose_protocol_cancel",
      kwargs: { protocol: 3, summary: "Found a fault", emergency: true }
    });
  });

  it("shows the error returned by the simulation API", async () => {
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/networks/local/simulate") {
        return json({ error: "Simulation request body is too large" }, 413);
      }
      return originalFetch(input);
    }));

    newProposal();
    fireEvent.change(screen.getByRole("textbox", { name: /topic/i }), {
      target: { value: "test proposal" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Simulate" }));
    expect(await screen.findByText("Simulation request body is too large")).toBeInTheDocument();
  });

  it("marks inactive downtime parameters when displaying the on-chain policy", async () => {
    renderApp();
    openView("Rules");
    expect(await screen.findByText("Downtime jail blocks (inactive)")).toBeInTheDocument();
    expect(screen.getByText("Downtime slash bps (inactive)").parentElement).toHaveTextContent("0");
    expect(screen.getByText("Selection mode").parentElement).toHaveTextContent("manual");
    expect(screen.getByText("Manual override enabled").parentElement).toHaveTextContent("Yes");
    expect(screen.getByText("Min self bond").parentElement).toHaveTextContent("100 000");
    expect(screen.getByText("Tiers").parentElement).toHaveTextContent('{"a":1}');
    expect(screen.getByText("Unset").parentElement).toHaveTextContent("—");
  });

  it("identifies immutable recovery vote types in network settings", async () => {
    renderApp();

    openView("Rules");
    expect(await screen.findByText(/10 recovery vote types are immutable/i)).toBeInTheDocument();
    const locked = (name: string) =>
      within(screen.getByText(name)).queryByLabelText("Immutable recovery type");
    expect(locked("Change vote types")).toBeInTheDocument();
    expect(locked("Topic vote")).not.toBeInTheDocument();
  });
});

/** Rewrite one response of the default network, or its status. */
function changeResponse(resource: string, change: (body: any) => unknown, status = 200) {
  const original = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const response = await original(input, init);
    return String(input).split("?")[0] === `/api/networks/local${resource}`
      ? json(change(await response.json()), status)
      : response;
  });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}
