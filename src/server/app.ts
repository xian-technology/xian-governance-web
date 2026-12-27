import { parseContractJson } from "@xian-tech/client";
import cors from "cors";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { CONTRACT_OR_ACCOUNT, isRecord } from "../shared/format.js";
import type { GovernanceLayer } from "../shared/types.js";
import type { GovernanceService } from "./governanceService.js";

export interface ApiOptions {
  /**
   * Cross-origin allowlist. The client is served by this same Express app,
   * so cross-origin access is opt-in. When empty, no `Access-Control-Allow-Origin`
   * is sent (same-origin only); use `["*"]` to allow any origin.
   */
  corsOrigins?: string[];
  /**
   * When false (default in production), API error responses omit internal
   * error text and return a generic message.
   */
  exposeErrors?: boolean;
}

export function createApiApp(
  service: GovernanceService,
  options: ApiOptions = {},
): express.Express {
  const app = express();
  // RPC replies can contain exact integers beyond the JSON number range.
  app.set("json replacer", (_key: string, value: unknown) =>
    typeof value === "bigint" ? { __big_int__: value.toString() } : value
  );
  const corsOrigins = options.corsOrigins ?? [];
  if (corsOrigins.length > 0) {
    app.use(cors({ origin: corsOrigins.includes("*") ? true : corsOrigins }));
  }
  const exposeErrors = options.exposeErrors ?? process.env.NODE_ENV !== "production";


  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.get("/api/networks", (_req, res) => {
    res.json({ networks: service.listNetworks() });
  });

  app.get("/api/networks/:networkId/overview", asyncHandler(async (req, res) => {
    res.json(await service.overview(param(req, "networkId")));
  }));

  app.get("/api/networks/:networkId/proposals", asyncHandler(async (req, res) => {
    res.json(await service.proposals(param(req, "networkId"), queryAccount(req)));
  }));

  app.get("/api/networks/:networkId/policy", asyncHandler(async (req, res) => {
    res.json(await service.policy(param(req, "networkId")));
  }));

  app.get("/api/networks/:networkId/history", asyncHandler(async (req, res) => {
    res.json(await service.history(param(req, "networkId")));
  }));

  app.get(
    "/api/networks/:networkId/proposals/:layer/:proposalId",
    asyncHandler(async (req, res) => {
      const layer = parseLayer(param(req, "layer"));
      const proposal = await service.proposal(
        param(req, "networkId"),
        layer,
        readProposalId(req),
        queryAccount(req),
      );
      if (!proposal) {
        res.status(404).json({ error: "proposal not found" });
        return;
      }
      res.json(proposal);
    }),
  );

  app.get(
    "/api/networks/:networkId/proposals/:layer/:proposalId/votes",
    asyncHandler(async (req, res) => {
      const layer = parseLayer(param(req, "layer"));
      res.json({
        votes: await service.proposalVotes(
          param(req, "networkId"),
          layer,
          readProposalId(req),
        )
      });
    }),
  );

  app.get("/api/networks/:networkId/validators", asyncHandler(async (req, res) => {
    res.json(await service.validators(param(req, "networkId")));
  }));

  app.get(
    "/api/networks/:networkId/state-patches",
    asyncHandler(async (req, res) => {
      res.json(await service.statePatches(param(req, "networkId")));
    }),
  );

  app.get("/api/networks/:networkId/treasury", asyncHandler(async (req, res) => {
    res.json(await service.treasury(param(req, "networkId")));
  }));

  app.get("/api/networks/:networkId/treasury/tokens/:name", asyncHandler(async (req, res) => {
    res.json(await service.holding(param(req, "networkId"), contractOrAccount(req)));
  }));

  app.get("/api/networks/:networkId/recipients/:name", asyncHandler(async (req, res) => {
    res.json(await service.recipient(param(req, "networkId"), contractOrAccount(req)));
  }));

  app.get("/api/networks/:networkId/transactions/:txHash", asyncHandler(async (req, res) => {
    const txHash = param(req, "txHash");
    if (!/^[0-9A-Fa-f]{64}$/.test(txHash)) {
      res.status(400).json({ error: "invalid transaction hash" });
      return;
    }
    res.json({ receipt: await service.receipt(param(req, "networkId"), txHash) });
  }));

  app.post("/api/networks/:networkId/simulate", express.text({ type: "application/json", limit: "1mb" }), asyncHandler(async (req, res) => {
    let body: unknown;
    try {
      body = typeof req.body === "string" ? parseContractJson(req.body) : null;
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : "invalid contract JSON" });
      return;
    }
    if (!isRecord(body)) {
      res.status(400).json({ error: "request body must be an object" });
      return;
    }
    res.json(await service.simulate(param(req, "networkId"), body));
  }));

  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (isRecord(error) && error.type === "entity.too.large") {
      res.status(413).json({ error: "Simulation request body is too large" });
      return;
    }
    const message = error instanceof Error ? error.message : "unknown error";
    const status = message.startsWith("unknown network")
      ? 404
      : message.startsWith("unknown governance layer") || /^invalid (proposal ID|name)$/.test(message)
        ? 400
        : 502;
    if (status >= 500 && !exposeErrors) {
      res.status(status).json({ error: "upstream chain request failed" });
      return;
    }
    res.status(status).json({ error: message });
  });

  return app;
}

function queryAccount(req: express.Request): string | null {
  const value = req.query.account;
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim();
  }
  return null;
}

/**
 * The browser runs only the site's own scripts, and no other page can put the
 * site into a frame and have people press its buttons unseen. A phone wallet is
 * reached through the servers of WalletConnect, which also needs its frame.
 */
const PAGE_HEADERS = {
  "Content-Security-Policy": [
    "default-src 'self'",
    "connect-src 'self' https://*.walletconnect.org https://*.walletconnect.com wss://*.walletconnect.org wss://*.walletconnect.com",
    "frame-src https://verify.walletconnect.org https://verify.walletconnect.com",
    "img-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'"
  ].join("; "),
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin"
};

export async function attachFrontend(app: express.Express): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    app.disable("x-powered-by");
    app.use((_req, res, next) => {
      res.set(PAGE_HEADERS);
      next();
    });
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const clientDir = path.resolve(__dirname, "../client");
    const indexFile = path.join(clientDir, "index.html");
    app.use(express.static(clientDir));
    // SPA fallback. Express 5 (path-to-regexp v8) rejects the bare "*" route,
    // so use a middleware that serves index.html for non-API GET requests.
    app.use((req, res, next) => {
      if (req.method !== "GET" || req.path.startsWith("/api/")) {
        next();
        return;
      }
      res.sendFile(indexFile);
    });
    return;
  }

  const { createServer } = await import("vite");
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: "spa"
  });
  app.use(vite.middlewares);
}

function parseLayer(value: string): GovernanceLayer {
  if (value === "protocol" || value === "validator") {
    return value;
  }
  throw new Error(`unknown governance layer ${value}`);
}

function readProposalId(req: express.Request): number {
  const text = param(req, "proposalId");
  const value = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(value)) throw new Error("invalid proposal ID");
  return value;
}

/** A name that goes into the path of a node query. */
function contractOrAccount(req: express.Request): string {
  const name = param(req, "name");
  if (!CONTRACT_OR_ACCOUNT.test(name)) throw new Error("invalid name");
  return name;
}

function param(req: express.Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== "string") {
    throw new Error(`missing route parameter ${name}`);
  }
  return value;
}

function asyncHandler(
  handler: (req: express.Request, res: express.Response) => Promise<void>,
) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    handler(req, res).catch(next);
  };
}
