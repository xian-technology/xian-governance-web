import type {
  GovernanceLayer,
  GovernanceHistoryResponse,
  GovernanceOverview,
  Holding,
  NetworkConfig,
  NetworkPolicy,
  ProposalDetail,
  ProposalListResponse,
  Receipt,
  RecipientCheck,
  StatePatchListResponse,
  Treasury,
  ValidatorListResponse
} from "../shared/types";
import { isRecord } from "../shared/format";

export async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = signal ? await fetch(path, { signal }) : await fetch(path);
  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}`);
  }
  return response.json() as Promise<T>;
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    const result: unknown = await response.json().catch(() => null);
    if (isRecord(result) && typeof result.error === "string" && result.error) {
      throw new Error(result.error);
    }
    throw new Error(`${path} returned ${response.status}`);
  }
  return response.json() as Promise<T>;
}

export function getNetworks() {
  return apiGet<{ networks: NetworkConfig[] }>("/api/networks");
}

export function getOverview(networkId: string) {
  return apiGet<GovernanceOverview>(`/api/networks/${networkId}/overview`);
}

export function getProposals(networkId: string, account?: string | null) {
  return apiGet<ProposalListResponse>(
    `/api/networks/${networkId}/proposals${accountQuery(account)}`,
  );
}

export function getPolicy(networkId: string) {
  return apiGet<NetworkPolicy>(`/api/networks/${networkId}/policy`);
}

export function getHistory(networkId: string) {
  return apiGet<GovernanceHistoryResponse>(`/api/networks/${networkId}/history`);
}

export async function getProposal(
  networkId: string,
  layer: GovernanceLayer,
  proposalId: number,
  account?: string | null,
) {
  const proposal = await apiGet<ProposalDetail>(
    `/api/networks/${networkId}/proposals/${layer}/${proposalId}${accountQuery(account)}`,
  );
  if (proposal.networkId !== networkId || proposal.layer !== layer || proposal.proposalId !== proposalId) {
    throw new Error("The server returned a different proposal. Refresh before voting.");
  }
  return proposal;
}

function accountQuery(account?: string | null): string {
  return account ? `?account=${encodeURIComponent(account)}` : "";
}

export function getValidators(networkId: string) {
  return apiGet<ValidatorListResponse>(`/api/networks/${networkId}/validators`);
}

export function getTreasury(networkId: string) {
  return apiGet<Treasury>(`/api/networks/${networkId}/treasury`);
}

/** What the treasury holds of one token, given by its contract. */
export function getHolding(networkId: string, token: string) {
  return apiGet<Holding>(`/api/networks/${networkId}/treasury/tokens/${token}`);
}

export function getRecipient(networkId: string, name: string) {
  return apiGet<RecipientCheck>(`/api/networks/${networkId}/recipients/${name}`);
}

export function getStatePatches(networkId: string) {
  return apiGet<StatePatchListResponse>(`/api/networks/${networkId}/state-patches`);
}

/** The receipt of a transaction, or null while the chain has not confirmed it. */
export async function getReceipt(networkId: string, txHash: string, signal?: AbortSignal) {
  const { receipt } = await apiGet<{ receipt: Receipt | null }>(`/api/networks/${networkId}/transactions/${txHash}`, signal);
  return receipt;
}

export async function simulate(networkId: string, body: unknown) {
  const result = await apiPost<unknown>(`/api/networks/${networkId}/simulate`, body);
  if (!isRecord(result)) {
    throw new Error("Simulation returned an invalid response.");
  }
  if (result.status !== 0) {
    throw new Error(String(result.result ?? "Simulation failed."));
  }
  return result;
}
