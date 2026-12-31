import type { WalletConnectOptions } from "@xian-tech/web-kit";

import { getOverview, getReceipt } from "./api";

type WalletNetwork = ReturnType<WalletConnectOptions["network"]>;

/** A network as a phone wallet needs it. This page reaches the chain only through its own server. */
export function walletNetwork(networkId: string): WalletNetwork {
  return {
    async getChainId() {
      const { chain } = await getOverview(networkId);
      if (!chain.chainId) throw new Error("The network chain id is not known yet.");
      return chain.chainId;
    },
    async waitForTx(txHash, { timeoutMs = 30_000, pollIntervalMs = 1000 }) {
      const deadline = Date.now() + timeoutMs;
      const request = new AbortController();
      const timer = setTimeout(() => request.abort(), timeoutMs);
      try {
        while (Date.now() < deadline) {
          const receipt = await getReceipt(networkId, txHash, request.signal).catch(() => null);
          const remaining = deadline - Date.now();
          if (remaining <= 0) break;
          if (receipt) return receipt;
          await new Promise((resolve) => setTimeout(resolve, Math.min(remaining, pollIntervalMs)));
        }
        throw new Error(`Transaction ${txHash} was not confirmed in time.`);
      } finally {
        clearTimeout(timer);
      }
    }
  };
}

let shown = "local";

/** The network on screen, for which a phone wallet gets connected. */
export const shownNetwork = () => walletNetwork(shown);

export function setShownNetwork(networkId: string): void {
  shown = networkId;
}
