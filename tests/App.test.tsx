import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/client/App";
import { RECOVERY_VOTE_TYPES } from "../src/client/validatorVote";

function renderApp() {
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
    renderApp();
    fireEvent.click((await screen.findAllByRole("button", { name: /proposals/i }))[0]);
    const all = await screen.findByRole("option", { name: "All statuses" });
    const options = [...(all.parentElement as HTMLSelectElement).options].map((o) => o.value);
    expect(options).toEqual(["all", "pending", "approved", "executed", "scheduled", "applied",
      "cancelled", "refused", "rejected", "expired"]);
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
            payload: { topic: "topic vote" },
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
            membership: { selection_mode: "manual", downtime_jail_blocks: 500, downtime_slash_bps: 0 },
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

  it("renders dashboard metrics and proposals", async () => {
    renderApp();

    await waitFor(() => {
      expect(screen.getByText("100")).toBeInTheDocument();
    });
    expect(screen.getByText("Active Validators")).toBeInTheDocument();
    expect(screen.getAllByText("topic vote").length).toBeGreaterThan(0);
    expect(await screen.findByText("Vote cast #1")).toBeInTheDocument();
    fireEvent.click(screen.getAllByText("topic vote")[0]);
    expect(await screen.findByRole("link", { name: /open reference/i })).toHaveAttribute(
      "href",
      "https://github.com/xian-network/governance/discussions/1",
    );
    expect(screen.getByText("Timeline")).toBeInTheDocument();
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

    fireEvent.click(screen.getByRole("button", { name: "Validators" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Validator list unavailable");
    expect(screen.getByRole("alert")).toHaveTextContent("The node could not provide a complete registry");
    expect(screen.queryByText("No validators found.")).not.toBeInTheDocument();
    expect(screen.queryByText("Operational Attention")).not.toBeInTheDocument();
  });

  it("renders a legitimate empty registry without an unavailable notice", async () => {
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      String(input) === "/api/networks/local/validators"
        ? json({ active: [], candidates: [], inactive: [] })
        : original(input, init));
    renderApp();

    fireEvent.click(screen.getByRole("button", { name: "Validators" }));

    expect(await screen.findAllByText("No validators found.")).toHaveLength(3);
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

    fireEvent.click(screen.getByRole("button", { name: "Validators" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Showing previously loaded records");
    expect(screen.getByText("cached-validator")).toBeInTheDocument();
  });

  it("shows actionable validator lifecycle, evidence, and unbond state", async () => {
    renderApp();

    fireEvent.click(screen.getByRole("button", { name: "Validators" }));
    expect(await screen.findByText("Exited / Removed")).toBeInTheDocument();
    expect(await screen.findByText("retired-validator")).toBeInTheDocument();
    expect(screen.getByText("rebalance eligible")).toBeInTheDocument();

    fireEvent.click(screen.getByText("retired-validator"));
    expect(await screen.findByText("Operator next step:")).toBeInTheDocument();
    expect(screen.getByText("Pending Unbond Total")).toBeInTheDocument();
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
    fireEvent.click(screen.getByRole("button", { name: "Validators" }));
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

    renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    fireEvent.click(screen.getByRole("button", { name: /Validator Governance/ }));
    fireEvent.change(screen.getByRole("textbox", { name: /topic/i }), {
      target: { value: "test proposal" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Simulate" }));
    expect(await screen.findByText("Only a validator may propose this vote.")).toBeInTheDocument();
    expect(screen.queryByText("Simulation ok")).not.toBeInTheDocument();
  });

  it("only displays a successful simulation for the call that was simulated", async () => {
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/networks/local/simulate") {
        return json({ status: 0, chi_used: 100 });
      }
      return originalFetch(input);
    }));

    renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    fireEvent.click(screen.getByRole("button", { name: /Validator Governance/ }));
    const topic = screen.getByRole("textbox", { name: /topic/i });
    fireEvent.change(topic, { target: { value: "first proposal" } });
    fireEvent.click(screen.getByRole("button", { name: "Simulate" }));
    expect(await screen.findByText("Simulation ok")).toBeInTheDocument();

    fireEvent.change(topic, { target: { value: "different proposal" } });
    expect(screen.queryByText("Simulation ok")).not.toBeInTheDocument();
  });

  it("cannot submit a prior hash after editing a source patch comment", () => {
    renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    fireEvent.click(screen.getByRole("button", { name: /Protocol State Patch/ }));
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
    renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    fireEvent.click(screen.getByRole("button", { name: /Protocol State Patch/ }));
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
      renderApp();
      fireEvent.click(screen.getByRole("button", { name: "Create" }));
      fireEvent.click(screen.getByRole("button", { name: /Protocol State Patch/ }));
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
    renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    fireEvent.click(screen.getByRole("button", { name }));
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
      const submit = openTemplate(/Protocol Upgrade/);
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
    const submit = openTemplate(/Protocol Cancellation/);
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

    renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    fireEvent.click(screen.getByRole("button", { name: /Validator Governance/ }));
    fireEvent.change(screen.getByRole("textbox", { name: /topic/i }), {
      target: { value: "test proposal" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Simulate" }));
    expect(await screen.findByText("Simulation request body is too large")).toBeInTheDocument();
  });

  it("marks inactive downtime parameters when displaying the on-chain policy", async () => {
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    expect(await screen.findByText("downtime_jail_blocks (inactive)")).toBeInTheDocument();
    expect(screen.getByText("downtime_slash_bps (inactive)").parentElement).toHaveTextContent("0");
    expect(screen.getByText("selection_mode")).toBeInTheDocument();
  });

  it("identifies immutable recovery vote types in network settings", async () => {
    renderApp();

    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(await screen.findByText(/10 recovery vote types are immutable/i)).toBeInTheDocument();
    expect(screen.getByText("change_types · immutable recovery")).toBeInTheDocument();
    expect(screen.getByText("topic_vote")).toBeInTheDocument();
  });
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}
