import { parseContractJson } from "@xian-tech/client";

/** Parse a JSON object typed into a form; `label` names the field in errors. */
export function parseJsonObject(value: string, label: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = parseContractJson(value);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new Error(`${label} must be valid JSON`);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

/** Parse an activation height; `earliest` is unknown until the chain status loads. */
export function parseActivationHeight(value: string, earliest: bigint | null): bigint {
  if (!/^\d+$/.test(value) || BigInt(value) <= 0n) {
    throw new Error("Activation height must be a positive integer");
  }
  const height = BigInt(value);
  if (earliest != null && height < earliest) {
    throw new Error(`Activation height must be ≥ ${earliest}.`);
  }
  return height;
}
