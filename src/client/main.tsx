import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { typeCommasAsPoints } from "@xian-tech/client";
import { enableWalletConnect } from "@xian-tech/web-kit";
import React from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { shownNetwork } from "./walletNetwork";
import "./styles/index.css";

// The project ID is public. An empty VITE_WALLETCONNECT_PROJECT_ID leaves only the browser extension.
enableWalletConnect({
  projectId: import.meta.env.VITE_WALLETCONNECT_PROJECT_ID ?? "5b4c41698ebed6e52ba745b9111eada9",
  name: "Xian Governance",
  description: "Vote on proposals of the Xian network",
  network: shownNetwork,
  walletUrl: "https://docs.xian.technology/tools/xian-wallet-browser"
});

typeCommasAsPoints(document);

const root = document.getElementById("root");
if (!root) {
  throw new Error("missing root element");
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchInterval: 15_000,
      staleTime: 5_000,
      retry: 1
    }
  }
});

createRoot(root).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </React.StrictMode>,
);
