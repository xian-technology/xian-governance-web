import { TxNotFoundError, XianClient } from "@xian-tech/client";
import type {
  XianEventListOptions,
  XianIndexedEvent,
  XianPageOptions,
  XianRecentEventsResult
} from "@xian-tech/client";

import { amountValue, asString, exactInteger, isRecord } from "../shared/format.js";
import type { ChainStatus, Holding, NetworkConfig, Receipt } from "../shared/types.js";

const READ_RETRY_DELAYS_MS = [250, 750];
const UNANSWERED_MESSAGE =
  /request failed|capacity exceeded|timed out|aborted|econnreset|socket hang up|returned 50[234]/i;

export class XianReadClient {
  readonly client: XianClient;

  constructor(readonly network: NetworkConfig) {
    this.client = new XianClient({
      vmProfile: "xian_vm_v2",
      rpcUrl: network.rpcUrl,
      dashboardUrl: network.dashboardUrl
    });
  }

  async getChainStatus(): Promise<ChainStatus> {
    const status = await withReadRetry(() => this.client.getStatus());
    const result = isRecord(status.result) ? status.result : {};
    const nodeInfo = isRecord(result.node_info) ? result.node_info : {};
    const syncInfo = isRecord(result.sync_info) ? result.sync_info : {};


    return {
      chainId:
        typeof nodeInfo.network === "string"
          ? nodeInfo.network
          : this.network.chainId ?? null,
      latestHeight: exactInteger(syncInfo.latest_block_height),
      latestBlockTime: asString(syncInfo.latest_block_time),
      catchingUp:
        typeof syncInfo.catching_up === "boolean" ? syncInfo.catching_up : null,
      nodeMoniker:
        typeof nodeInfo.moniker === "string" ? nodeInfo.moniker : null
    };
  }

  /** The receipt of a transaction, or null while the chain has not confirmed it. */
  async receipt(txHash: string): Promise<Receipt | null> {
    try {
      const { success, message } = await this.client.getTx(txHash);
      return { success, message, txHash };
    } catch (error) {
      if (error instanceof TxNotFoundError) return null;
      throw error;
    }
  }

  async call<T = unknown>(
    contract: string,
    method: string,
    kwargs: Record<string, unknown> = {},
  ): Promise<T> {
    return withReadRetry(
      () =>
        this.client.call({
          sender: "governance-web",
          contract,
          function: method,
          kwargs
        }) as Promise<T>,
    );
  }

  async getState<T = unknown>(
    contract: string,
    variable: string,
    keys: string[] = [],
  ): Promise<T | null> {
    return (await withReadRetry(() =>
      this.client.getState(contract, variable, keys),
    )) as T | null;
  }

  tokenBalance(token: string, holder: string): Promise<unknown> {
    return withReadRetry(() => this.client.getBalance(holder, { contract: token }));
  }

  /** The first balances of `holder` in the index and how many there are; null when the node keeps no index. */
  async indexedHoldings(holder: string): Promise<{ holdings: Holding[]; total: number } | null> {
    const { available, items, total } = await withReadRetry(() => this.client.getTokenBalances(holder));
    if (!available) return null;
    const holdings = items.map(({ contract, symbol, balance }) => ({
      token: contract, symbol: asString(symbol), balance: amountValue(balance)
    }));
    return { holdings, total };
  }

  async contractMethods(contract: string): Promise<string[]> {
    const methods = await withReadRetry(() => this.client.getContractMethods(contract));
    return methods.map(({ name }) => name);
  }

  async contractExists(contract: string): Promise<boolean> {
    return (await withReadRetry(() => this.client.getContractSource(contract))) !== null;
  }

  nextNonce(address: string): Promise<number | bigint> {
    return withReadRetry(() => this.client.getNonce(address));
  }

  async abciValue<T = unknown>(path: string): Promise<T | null> {
    return withReadRetry(() => this.client.abciValue<T>(path));
  }

  async listEvents(
    contract: string,
    event: string,
    options?: XianEventListOptions,
  ): Promise<XianIndexedEvent[]> {
    return withReadRetry(() => this.client.listEvents(contract, event, options));
  }

  async recentEvents(options?: XianPageOptions): Promise<XianRecentEventsResult> {
    return withReadRetry(() => this.client.getRecentEvents(options));
  }

  async scanKeySuffixes(prefix: string, limit = 200): Promise<string[]> {
    const suffixes: string[] = [];
    const seenCursors = new Set<string>();
    let after: string | null = null;
    for (;;) {
      const parts = [`/keys/${prefix}`, `limit=${limit}`];
      if (after) {
        parts.push(`after=${after}`);
      }
      const result = await this.abciValue<{
        items?: string[];
        next_after?: string | null;
        has_more?: boolean;
      }>(parts.join("/"));
      const items = Array.isArray(result?.items) ? result.items : [];
      suffixes.push(...items.filter((item): item is string => typeof item === "string"));
      if (!result?.has_more || !result.next_after) {
        return suffixes;
      }
      if (seenCursors.has(result.next_after)) {
        throw new Error("key pagination returned a repeated cursor");
      }
      seenCursors.add(result.next_after);
      after = result.next_after;
    }
  }
}

async function withReadRetry<T>(operation: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= READ_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt >= READ_RETRY_DELAYS_MS.length || !isUnanswered(error)) {
        throw error;
      }
      await sleep(READ_RETRY_DELAYS_MS[attempt] ?? 0);
    }
  }
  throw lastError;
}

/** Fall back when the contract refused a read. A node that did not answer stays an error. */
export function whenRefused<T>(fallback: () => T): (error: unknown) => T {
  return (error) => {
    if (isUnanswered(error)) throw error;
    return fallback();
  };
}

function isUnanswered(error: unknown): boolean {
  return error instanceof Error &&
    (/transport|timeout/i.test(error.name) || UNANSWERED_MESSAGE.test(error.message));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
