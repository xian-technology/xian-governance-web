import { afterEach, describe, expect, it, vi } from "vitest";

import { navigate, parsePath, pathFor, type Route } from "../src/client/router";

describe("console routes", () => {
  it.each<[string, Route]>([
    ["/", { view: "overview" }],
    ["/proposals", { view: "proposals" }],
    ["/proposals/protocol/14", { view: "proposal", layer: "protocol", proposalId: 14 }],
    ["/validators", { view: "validators" }],
    ["/validators/node%2Fa", { view: "validator", account: "node/a" }],
    ["/patches", { view: "patches" }],
    ["/patches/fix%20balances", { view: "patch", patchId: "fix balances" }],
    ["/new", { view: "create" }],
    ["/rules", { view: "rules" }]
  ])("reads and writes %s", (path, route) => {
    expect(parsePath(path)).toEqual(route);
    expect(pathFor(route)).toBe(path);
  });

  it.each([
    ["/proposals/other/1", "proposals"],
    ["/proposals/protocol/1x", "proposals"],
    ["/proposals/protocol/9007199254740993", "proposals"],
    ["/proposals/protocol", "proposals"],
    ["/validators/%E0%A4%A", "validators"],
    ["/nowhere", "overview"]
  ])("falls back to the nearest list for %s", (path, view) => {
    expect(parsePath(path)).toEqual({ view });
  });
});

describe("navigate", () => {
  afterEach(() => { Reflect.deleteProperty(document, "startViewTransition"); });

  it.each([false, true])("opens the page at its top (view transitions: %s)", (animated) => {
    const transition = vi.fn((show: () => void) => {
      show();
      return { ready: Promise.reject(new Error("hidden tab")) };
    });
    if (animated) Object.assign(document, { startViewTransition: transition });
    document.documentElement.scrollTop = 300;
    navigate({ view: "proposal", layer: "protocol", proposalId: 14 });
    expect(window.location.pathname).toBe("/proposals/protocol/14");
    expect(document.documentElement.scrollTop).toBe(0);
    expect(transition).toHaveBeenCalledTimes(animated ? 1 : 0);
  });
});
