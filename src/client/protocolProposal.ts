import { parseContractJson } from "@xian-tech/client";

import { parseJsonObject } from "./proposalInputs";

/** `PROTOCOL_COMPONENT_NAMES` in the governance contract. */
export const PROTOCOL_COMPONENTS = [
  "execution_revision",
  "gas_schedule",
  "bytecode_version",
  "set_codec",
  "compiler_admission_revision",
  "tx_admission_revision",
  "account_authorization_revision",
  "state_root"
] as const;

/** Parse the number of the protocol to schedule or cancel; genesis runs protocol 1. */
export function parseProtocol(value: string): unknown {
  const text = value.trim();
  if (!/^\d+$/.test(text) || BigInt(text) < 2n) {
    throw new Error("Protocol number must be a whole number of at least 2");
  }
  return parseContractJson(BigInt(text).toString());
}

/** Parse the component revisions copied from the approved release. */
export function parseComponents(value: string): Record<string, unknown> {
  const components = parseJsonObject(value, "Components");
  const missing = PROTOCOL_COMPONENTS.filter((name) => !Object.hasOwn(components, name));
  const known: readonly string[] = PROTOCOL_COMPONENTS;
  const unknown = Object.keys(components).filter((name) => !known.includes(name));
  const problems = [
    missing.length ? `missing: ${missing.join(", ")}` : "",
    unknown.length ? `unknown: ${unknown.join(", ")}` : ""
  ].filter(Boolean);
  if (problems.length) {
    throw new Error(`Components must be exactly the eight protocol components (${problems.join("; ")}).`);
  }
  for (const name of PROTOCOL_COMPONENTS) {
    if (typeof components[name] !== "string" || !components[name]) {
      throw new Error(`Component ${name} must be non-empty text.`);
    }
  }
  return components;
}
