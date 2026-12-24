import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
  getStatus: vi.fn(),
  getState: vi.fn(),
  abciValue: vi.fn(),
  listEvents: vi.fn(),
  getRecentEvents: vi.fn(),
  getTx: vi.fn(),
  TxNotFoundError: class extends Error {}
}));

vi.mock("@xian-tech/client", () => ({
  TxNotFoundError: mocks.TxNotFoundError,
  XianClient: class {
    call = mocks.call;
    getStatus = mocks.getStatus;
    getState = mocks.getState;
    abciValue = mocks.abciValue;
    listEvents = mocks.listEvents;
    getRecentEvents = mocks.getRecentEvents;
    getTx = mocks.getTx;
  }
}));

const { XianReadClient } = await import("../src/server/rpc");

const network = {
  id: "local",
  name: "Local",
  rpcUrl: "http://127.0.0.1:26657",
  governanceContract: "governance",
  membershipContract: "validators"
};

describe("XianReadClient", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("retries transient read transport failures", async () => {
    mocks.call
      .mockRejectedValueOnce(new Error("request failed for http://127.0.0.1:26657/abci_query"))
      .mockResolvedValueOnce({ ok: true });

    const client = new XianReadClient(network);

    await expect(client.call("validators", "get_policy_config")).resolves.toEqual({
      ok: true
    });
    expect(mocks.call).toHaveBeenCalledTimes(2);
  });

  it("asks again when the node has no room for a simulated read", async () => {
    mocks.call
      .mockRejectedValueOnce(new Error("Simulation capacity exceeded on this node; retry later"))
      .mockResolvedValueOnce(["one"]);
    await expect(new XianReadClient(network).call("validators", "get_active_validators")).resolves.toEqual(["one"]);
  });

  it("tells an unconfirmed transaction from an unreachable node, and leaves out the bulk of a receipt", async () => {
    const client = new XianReadClient(network);
    mocks.getTx
      .mockResolvedValueOnce({ success: true, message: "None", txHash: "AB", execution: { state: [] } })
      .mockRejectedValueOnce(new mocks.TxNotFoundError("tx (AB) not found"))
      .mockRejectedValueOnce(new Error("node stopped"));
    await expect(client.receipt("AB")).resolves.toEqual({ success: true, message: "None", txHash: "AB" });
    await expect(client.receipt("AB")).resolves.toBeNull();
    await expect(client.receipt("AB")).rejects.toThrow("node stopped");
  });

  it("does not report an unreadable state value as an absent one", async () => {
    mocks.getState.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("node stopped"));
    const client = new XianReadClient(network);
    await expect(client.getState("governance", "proposal_count")).resolves.toBeNull();
    await expect(client.getState("governance", "proposal_count")).rejects.toThrow("node stopped");
  });

  it("does not retry contract-level read errors", async () => {
    mocks.call.mockRejectedValueOnce(new Error("ABCI query failed"));

    const client = new XianReadClient(network);

    await expect(client.call("validators", "missing_view")).rejects.toThrow(
      "ABCI query failed",
    );
    expect(mocks.call).toHaveBeenCalledTimes(1);
  });

  it("collects successive key pages until the final cursor", async () => {
    mocks.abciValue
      .mockResolvedValueOnce({ items: ["a"], has_more: true, next_after: "a" })
      .mockResolvedValueOnce({ items: ["b"], has_more: false, next_after: null });
    const client = new XianReadClient(network);

    await expect(client.scanKeySuffixes("validators.pending:", 1)).resolves.toEqual(["a", "b"]);
    expect(mocks.abciValue.mock.calls).toEqual([
      ["/keys/validators.pending:/limit=1"],
      ["/keys/validators.pending:/limit=1/after=a"]
    ]);
  });

  it.each([[["a", "a"], 2], [["a", "b", "a"], 3]] as const)(
    "rejects a repeated pagination cursor before requesting another page (%j)",
    async (cursors, requests) => {
      for (const cursor of cursors) {
        mocks.abciValue.mockResolvedValueOnce({ items: [cursor], has_more: true, next_after: cursor });
      }
      mocks.abciValue.mockRejectedValueOnce(new Error("unbounded repeated page request"));
      const client = new XianReadClient(network);

      await expect(client.scanKeySuffixes("validators.pending:")).rejects.toThrow(
        "key pagination returned a repeated cursor"
      );
      expect(mocks.abciValue).toHaveBeenCalledTimes(requests);
    }
  );
});
