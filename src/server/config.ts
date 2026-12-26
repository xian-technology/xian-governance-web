import type { NetworkConfig } from "../shared/types.js";

export interface AppConfig {
  host: string;
  port: number;
  networks: NetworkConfig[];
  corsOrigins: string[];
}

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 4173;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  // An empty setting, as in a copied .env.example, means its default.
  const text = (name: string): string | undefined => env[name]?.trim() || undefined;
  const url = (name: string, fallback: string): string => {
    const value = text(name) ?? fallback;
    if (!/^https?:$/.test(URL.parse(value)?.protocol ?? "")) {
      throw new Error(`${name} must be an http(s) URL`);
    }
    return value;
  };

  return {
    host: normalizeBindHost(text("XIAN_GOVERNANCE_HOST") ?? text("HOST") ?? DEFAULT_HOST),
    port: parsePort(text("PORT")),
    corsOrigins: (env.CORS_ORIGINS ?? "")
      .split(",")
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
    networks: [
      {
        id: text("XIAN_NETWORK_ID") ?? "local",
        name: text("XIAN_NETWORK_NAME") ?? "Local Xian",
        chainId: text("XIAN_CHAIN_ID"),
        rpcUrl: url("XIAN_RPC_URL", "http://127.0.0.1:26657"),
        dashboardUrl: url("XIAN_DASHBOARD_URL", "http://127.0.0.1:8080"),
        governanceContract: text("XIAN_GOVERNANCE_CONTRACT") ?? "governance",
        membershipContract: text("XIAN_MEMBERSHIP_CONTRACT") ?? "validators"
      }
    ]
  };
}

function parsePort(value: string | undefined): number {
  const port = Number(value ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error("PORT must be a port number");
  }
  return port;
}

export function formatListenUrl(host: string, port: number): string {
  const normalizedHost = normalizeBindHost(host);
  const urlHost = normalizedHost.includes(":")
    ? `[${normalizedHost}]`
    : normalizedHost;
  return `http://${urlHost}:${port}`;
}

function normalizeBindHost(host: string): string {
  const trimmed = host.trim();
  if (trimmed.length === 0) {
    return DEFAULT_HOST;
  }
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}
