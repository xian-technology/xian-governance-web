import { afterEach, describe, expect, it, vi } from "vitest";

import { walletNetwork } from "../src/client/walletNetwork";

const HASH = "A".repeat(64);
const RECEIPT = { success: true, message: "None", txHash: HASH };

/** Answers of this site's server, by path; a list is given out one by one. */
function serve(answers: Record<string, unknown[]>) {
  const fetched = vi.fn(async (path: string) => {
    const queue = answers[path]!;
    return new Response(JSON.stringify(queue.length > 1 ? queue.shift() : queue[0]));
  });
  vi.stubGlobal("fetch", fetched);
  return fetched;
}

afterEach(() => vi.unstubAllGlobals());

describe("the network a phone wallet is connected for", () => {
  it("has the chain ID the server reports for the chosen network", async () => {
    serve({ "/api/networks/second/overview": [{ chain: { chainId: "chain-2" } }] });

    await expect(walletNetwork("second").getChainId()).resolves.toBe("chain-2");
  });

  it("is refused while the chain is unknown", async () => {
    serve({ "/api/networks/local/overview": [{ chain: { chainId: null } }] });

    await expect(walletNetwork("local").getChainId()).rejects.toThrow("chain id");
  });

  it("confirms a transaction once the server finds its receipt", async () => {
    const fetched = serve({ [`/api/networks/local/transactions/${HASH}`]: [{ receipt: null }, { receipt: RECEIPT }] });

    await expect(walletNetwork("local").waitForTx(HASH, { pollIntervalMs: 1 })).resolves.toEqual(RECEIPT);
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  it("keeps looking while the server fails, but not beyond the time limit", async () => {
    vi.stubGlobal("fetch", async () => { throw new TypeError("Failed to fetch"); });

    await expect(walletNetwork("local").waitForTx(HASH, { timeoutMs: 20, pollIntervalMs: 5 })).rejects.toThrow("not confirmed");
  });
});
