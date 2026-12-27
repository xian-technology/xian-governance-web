import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useMemo } from "react";

import type { GovernanceOverview, ProposalSummary } from "../shared/types";
import { shortAddress } from "../shared/format";
import { getProposals, getTreasury, getValidators } from "./api";
import type { useXianWallet } from "./wallet";

/** The network being viewed and the wallet acting on it, shared by every page. */
export interface ConsoleSession {
  networkId: string;
  networkName: string;
  overview?: GovernanceOverview;
  wallet: ReturnType<typeof useXianWallet>;
}

const ConsoleContext = createContext<ConsoleSession | null>(null);
export const ConsoleProvider = ConsoleContext.Provider;

export function useConsole(): ConsoleSession {
  const session = useContext(ConsoleContext);
  if (!session) throw new Error("useConsole must be used inside <ConsoleProvider>");
  return session;
}

export function useProposals() {
  const { networkId, wallet } = useConsole();
  return useQuery({
    queryKey: ["proposals", networkId, wallet.account],
    queryFn: () => getProposals(networkId, wallet.account)
  });
}

export function useValidators() {
  const { networkId } = useConsole();
  return useQuery({
    queryKey: ["validators", networkId],
    queryFn: () => getValidators(networkId)
  });
}

export function useTreasury() {
  const { networkId } = useConsole();
  return useQuery({ queryKey: ["treasury", networkId], queryFn: () => getTreasury(networkId) });
}

/** Monikers of every registered validator, by account. */
export function useMonikers(): Map<string, string | null | undefined> {
  const validators = useValidators().data;
  return useMemo(() => {
    const { active = [], candidates = [], inactive = [] } = validators ?? {};
    return new Map([...active, ...candidates, ...inactive].map(({ account, moniker }) => [account, moniker]));
  }, [validators]);
}

/** Name an account by its validator moniker when it has one. */
export function useAccountName(): (account: string | null | undefined) => string {
  const monikers = useMonikers();
  return (account) => monikers.get(account ?? "") || shortAddress(account);
}

export function useRefreshProposals() {
  const { networkId } = useConsole();
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      ["proposals", "proposal", "history", "overview", "patches", "treasury", "holding"].map((key) =>
        queryClient.invalidateQueries({ queryKey: [key, networkId] }),
      ),
    );
}

export function needsVote(proposal: ProposalSummary): boolean {
  return proposal.status === "pending" && Boolean(proposal.viewer?.eligible);
}
