import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

import type { GovernanceLayer } from "../shared/types";

/** Every page of the console. Each one has its own shareable address. */
export type Route =
  | { view: "overview" | "proposals" | "validators" | "treasury" | "patches" | "create" | "rules" }
  | { view: "proposal"; layer: GovernanceLayer; proposalId: number }
  | { view: "validator"; account: string }
  | { view: "patch"; patchId: string };

export function pathFor(route: Route): string {
  switch (route.view) {
    case "overview":
      return "/";
    case "proposal":
      return `/proposals/${route.layer}/${route.proposalId}`;
    case "validator":
      return `/validators/${encodeURIComponent(route.account)}`;
    case "patch":
      return `/patches/${encodeURIComponent(route.patchId)}`;
    case "create":
      return "/new";
    default:
      return `/${route.view}`;
  }
}

export function parsePath(path: string): Route {
  const [section, id, detail] = path.split("/").filter(Boolean).map(decodeSegment);
  switch (section) {
    case "proposals":
      return parseProposal(id, detail);
    case "validators":
      return id ? { view: "validator", account: id } : { view: "validators" };
    case "patches":
      return id ? { view: "patch", patchId: id } : { view: "patches" };
    case "new":
      return { view: "create" };
    case "treasury":
    case "rules":
      return { view: section };
    default:
      return { view: "overview" };
  }
}

function parseProposal(layer = "", id = ""): Route {
  const proposalId = Number(id);
  const known = layer === "protocol" || layer === "validator";
  return known && /^\d+$/.test(id) && Number.isSafeInteger(proposalId)
    ? { view: "proposal", layer, proposalId }
    : { view: "proposals" };
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return "";
  }
}

const NAVIGATED = "console:navigated";

function subscribe(listener: () => void): () => void {
  window.addEventListener("popstate", listener);
  window.addEventListener(NAVIGATED, listener);
  return () => {
    window.removeEventListener("popstate", listener);
    window.removeEventListener(NAVIGATED, listener);
  };
}

export function usePath(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname);
}

/** Open a page, letting shared elements such as a proposal title travel with it. */
export function navigate(route: Route): void {
  const show = () => {
    window.history.pushState(null, "", pathFor(route));
    window.dispatchEvent(new Event(NAVIGATED));
    document.documentElement.scrollTop = 0;
  };
  if (!document.startViewTransition) {
    show();
    return;
  }
  // The browser skips the animation in a hidden tab; the page still changes.
  document.startViewTransition(() => flushSync(show)).ready.catch(() => undefined);
}
