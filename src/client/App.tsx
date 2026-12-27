import { useQuery } from "@tanstack/react-query";
import { ToastProvider } from "@xian-tech/web-kit";
import { useEffect, useState } from "react";

import { getNetworks, getOverview } from "./api";
import { ConsoleProvider } from "./console";
import { CreateProposal } from "./CreateProposal";
import { DEFAULT_FILTERS } from "./proposalFilters";
import { navigate, parsePath, usePath, type Route } from "./router";
import { Masthead, SessionNotices, TabBar } from "./Shell";
import { Toasts } from "./Toasts";
import { Overview } from "./views/Overview";
import { PatchPage, Patches } from "./views/Patches";
import { ProposalPage } from "./views/ProposalPage";
import { Proposals } from "./views/Proposals";
import { Rules } from "./views/Rules";
import { Treasury } from "./views/Treasury";
import { ValidatorPage } from "./views/ValidatorPage";
import { Validators } from "./views/Validators";
import { useXianWallet } from "./wallet";
import { setShownNetwork } from "./walletNetwork";

export function App() {
  const wallet = useXianWallet();
  const path = usePath();
  const route = parsePath(path);
  const [chosenNetwork, setChosenNetwork] = useState<string | null>(null);
  const networks = useQuery({ queryKey: ["networks"], queryFn: getNetworks }).data?.networks ?? [];
  const networkId = chosenNetwork ?? networks[0]?.id ?? "local";
  const networkName = networks.find(({ id }) => id === networkId)?.name ?? networkId;
  const overview = useQuery({
    queryKey: ["overview", networkId],
    queryFn: () => getOverview(networkId)
  }).data;

  useEffect(() => {
    document.title = `${pageTitle(route)} | Xian Governance`;
    // The address alone decides the title.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  useEffect(() => setShownNetwork(networkId), [networkId]);

  function chooseNetwork(id: string) {
    setChosenNetwork(id);
    // A proposal, validator or patch page belongs to the network it was opened on.
    navigate({ view: "overview" });
  }

  return (
    <ConsoleProvider value={{ networkId, networkName, overview, wallet }}>
      <ToastProvider>
        <a className="skip" href="#main">Skip to content</a>
        <Masthead view={route.view} networks={networks} onNetwork={chooseNetwork} />
        <main id="main" tabIndex={-1}>
          <SessionNotices />
          <Page route={route} />
        </main>
        <TabBar view={route.view} />
        <Toasts />
      </ToastProvider>
    </ConsoleProvider>
  );
}

function Page({ route }: { route: Route }) {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  switch (route.view) {
    case "overview":
      return <Overview />;
    case "proposals":
      return <Proposals filters={filters} onFilter={setFilters} />;
    case "proposal":
      return <ProposalPage layer={route.layer} proposalId={route.proposalId} />;
    case "validators":
      return <Validators />;
    case "validator":
      return <ValidatorPage account={route.account} />;
    case "treasury":
      return <Treasury />;
    case "patches":
      return <Patches />;
    case "patch":
      return <PatchPage patchId={route.patchId} />;
    case "create":
      return <CreateProposal />;
    case "rules":
      return <Rules />;
  }
}

const PAGE_TITLES = {
  overview: "Overview",
  proposals: "Proposals",
  validators: "Validators",
  validator: "Validator",
  treasury: "Treasury",
  patches: "State patches",
  patch: "State patch",
  create: "New proposal",
  rules: "Rules"
};

function pageTitle(route: Route): string {
  return route.view === "proposal" ? `Proposal #${route.proposalId}` : PAGE_TITLES[route.view];
}
