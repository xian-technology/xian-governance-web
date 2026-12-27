import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { attachFrontend, createApiApp } from "../src/server/app";
import type { GovernanceService } from "../src/server/governanceService";

const network = {
  id: "local",
  name: "Local",
  rpcUrl: "http://127.0.0.1:26657",
  governanceContract: "governance",
  membershipContract: "validators"
};

function fakeService(): GovernanceService {
  return {
    listNetworks: () => [network],
    overview: async () => ({
      network,
      chain: {
        chainId: "test-chain",
        latestHeight: 42,
        catchingUp: false,
        nodeMoniker: "node"
      },
      activeValidators: 2,
      totalVotingWeight: 20,
      pendingProposals: 1,
      expiringSoon: 0,
      scheduledPatches: 0
    }),
    proposals: async () => ({
      proposals: [
        {
          networkId: "local",
          layer: "validator",
          proposalId: 1,
          kind: "validator_vote",
          type: "topic_vote",
          title: "topic vote",
          summary: "topic vote",
          status: "pending",
          yesVotes: 1,
          noVotes: 0,
          yesWeight: 10,
          noWeight: 0,
          requiredYesVotes: 2,
          requiredYesWeight: 20,
          totalWeightSnapshot: 20
        }
      ]
    }),
    history: async () => ({
      available: true,
      events: [
        {
          id: 1,
          layer: "validator",
          proposalId: 1,
          contract: "validators",
          event: "ValidatorProposalVoted",
          title: "Vote cast #1",
          txHash: "abc123",
          blockHeight: 42,
          createdAt: "2026-01-01T00:00:00Z",
          actor: "node1",
          data: { proposal_id: 1, voter: "node1", vote: "yes" }
        }
      ]
    }),
    proposal: async () => ({
      networkId: "local",
      layer: "validator",
      proposalId: 1,
      kind: "validator_vote",
      type: "topic_vote",
      title: "topic vote",
      summary: "topic vote",
      status: "pending",
      yesVotes: 1,
      noVotes: 0,
      yesWeight: 10,
      noWeight: 0,
      requiredYesVotes: 2,
      requiredYesWeight: 20,
      totalWeightSnapshot: 20,
      votes: [
        {
          proposalId: 1,
          layer: "validator",
          voter: "node1",
          vote: "yes",
          weight: 10
        }
      ],
      payload: { type: "topic_vote" }
    }),
    proposalVotes: async () => [
      {
        proposalId: 1,
        layer: "validator",
        voter: "node1",
        vote: "yes",
        weight: 10
      }
    ],
    validators: async () => ({
      active: [{ account: "node1", active: true, power: 10 }],
      candidates: [],
      inactive: [{ account: "node-old", active: false, power: 0, status: "left" }]
    }),
    statePatches: async () => ({ patches: [] }),
    simulate: async () => ({ result: "ok" })
  } as unknown as GovernanceService;
}

describe("api app", () => {
  it("reports an oversized simulation as a client error without calling the node", async () => {
    let simulated = false;
    const service = fakeService();
    service.simulate = async () => {
      simulated = true;
      return { result: "ok" };
    };
    await request(createApiApp(service, { exposeErrors: false }))
      .post("/api/networks/local/simulate")
      .send({ kwargs: { source: "x".repeat(1024 * 1024) } })
      .expect(413)
      .expect(({ body }) => {
        expect(body.error).toMatch(/too large/i);
      });
    expect(simulated).toBe(false);
  });

  it("answers for the treasury and refuses names that no contract or account can have", async () => {
    const service = {
      ...fakeService(),
      treasury: async () => ({ waits: true }),
      holding: async (_network: string, token: string) => ({ token }),
      recipient: async (_network: string, name: string) => ({ name })
    } as unknown as GovernanceService;
    const app = createApiApp(service);
    await request(app).get("/api/networks/local/treasury").expect(200, { waits: true });
    await request(app).get("/api/networks/local/treasury/tokens/con_usd").expect(200, { token: "con_usd" });
    await request(app).get(`/api/networks/local/recipients/${"a".repeat(64)}`).expect(200, { name: "a".repeat(64) });
    for (const path of ["treasury/tokens/con_usd%2Fx", "recipients/%27", "recipients/Alice", `recipients/${"A".repeat(64)}`]) {
      await request(app).get(`/api/networks/local/${path}`).expect(400, { error: "invalid name" });
    }
  });

  it("tells whether a transaction is confirmed", async () => {
    const receipt = vi.fn(async (_network: string, txHash: string) =>
      txHash === "A".repeat(64) ? { success: false, message: "Expired", txHash } : null);
    const app = createApiApp({ ...fakeService(), receipt } as unknown as GovernanceService);

    await request(app).get(`/api/networks/local/transactions/${"A".repeat(64)}`)
      .expect(200, { receipt: { success: false, message: "Expired", txHash: "A".repeat(64) } });
    await request(app).get(`/api/networks/local/transactions/${"B".repeat(64)}`).expect(200, { receipt: null });
    await request(app).get("/api/networks/local/transactions/abc%2Fstatus").expect(400);
    expect(receipt).toHaveBeenCalledTimes(2);
  });

  it("preserves large integers in simulation replies", async () => {
    const service = fakeService();
    const simulate = async () => ({ result: { amount: 9007199254740993n } });
    const app = createApiApp({ ...service, simulate } as unknown as GovernanceService);
    await request(app)
      .post("/api/networks/local/simulate")
      .send({ contract: "currency", function: "balance_of", kwargs: {} })
      .expect(200)
      .expect(({ body }) => {
        expect(body.result.amount).toEqual({ __big_int__: "9007199254740993" });
      });
  });

  it("serves overview, proposal detail, votes, and validators", async () => {
    const app = createApiApp(fakeService());

    await request(app).get("/api/networks").expect(200).expect(({ body }) => {
      expect(body.networks[0].id).toBe("local");
    });
    await request(app)
      .get("/api/networks/local/overview")
      .expect(200)
      .expect(({ body }) => {
        expect(body.chain.latestHeight).toBe(42);
      });
    await request(app)
      .get("/api/networks/local/proposals/validator/1")
      .expect(200)
      .expect(({ body }) => {
        expect(body.votes[0].vote).toBe("yes");
      });
    await request(app)
      .get("/api/networks/local/history")
      .expect(200)
      .expect(({ body }) => {
        expect(body.events[0].event).toBe("ValidatorProposalVoted");
      });
    await request(app)
      .get("/api/networks/local/validators")
      .expect(200)
      .expect(({ body }) => {
        expect(body.active[0].account).toBe("node1");
        expect(body.inactive[0].status).toBe("left");
      });
  });
});

it("preflights user-authored JSON without rounding nested contract numbers", async () => {
  const simulate = async (_network: string, payload: unknown) => payload;
  const app = createApiApp({ ...fakeService(), simulate } as unknown as GovernanceService);
  const amount = "9007199254740993.000000000000000000000000000001";
  await request(app).post("/api/networks/local/simulate").type("application/json")
    .send(`{"kwargs":{"args":[${amount},9007199254740993,"1e-3"]}}`).expect(200)
    .expect(({body}) => expect(body.kwargs.args).toEqual([
      {__fixed__: amount}, {__big_int__: "9007199254740993"}, "1e-3"
    ]));
  await request(app).post("/api/networks/local/simulate").type("application/json")
    .send('{"kwargs":{"value":1e-31}}').expect(400);
});

it("the site cannot be framed, and runs only its own scripts", async () => {
  vi.stubEnv("NODE_ENV", "production");
  const app = createApiApp({} as GovernanceService);
  await attachFrontend(app);
  vi.unstubAllEnvs();
  const { headers } = await request(app).get("/main.tsx"); // Any file of the client.
  const policy = headers["content-security-policy"];
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).toContain("default-src 'self'");
  expect(policy).not.toContain("script-src");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("strict-origin");
  expect(headers).not.toHaveProperty("x-powered-by");
});
