import { parseContractJson } from "@xian-tech/client";

import { computeStatePatchBundleHash, parseStatePatchBundle } from "../shared/statePatchHash";
import type { GovernanceOverview } from "../shared/types";
import { parseActivationHeight, parseJsonObject } from "./proposalInputs";
import { parseComponents, parseProtocol } from "./protocolProposal";
import { buildValidatorArg, getVoteTypeSpec, VOTE_TYPE_SPECS } from "./validatorVote";
import type { GovernanceContracts } from "./wallet";

export type Template = "contract_call" | "state_patch" | "protocol_upgrade" | "protocol_cancel" | "validator_vote";

export interface ProposalCall {
  contract: string;
  function: string;
  kwargs: Record<string, unknown>;
}

/** A bundle hash and the identity of the exact text it was computed from. */
interface HashedBundle {
  source: string;
  hash: string;
  patchId: string;
  activationHeight: string;
}

/** Everything typed into the proposal form. Fields outlive a change of template. */
export interface ProposalDraft {
  template: Template;
  summary: string;
  uri: string;
  emergency: boolean;
  activationHeight: string;
  targetContract: string;
  targetFunction: string;
  kwargsJson: string;
  protocol: string;
  componentsJson: string;
  patchId: string;
  bundleHash: string;
  bundleJson: string;
  hashedBundle: HashedBundle | null;
  voteType: string;
  fieldValues: Record<string, string>;
  rawArgJson: string;
}

export const EMPTY_DRAFT: ProposalDraft = {
  template: "validator_vote",
  summary: "",
  uri: "",
  emergency: false,
  activationHeight: "",
  targetContract: "",
  targetFunction: "",
  kwargsJson: "{}",
  protocol: "",
  componentsJson: "",
  patchId: "",
  bundleHash: "",
  bundleJson: "",
  hashedBundle: null,
  voteType: VOTE_TYPE_SPECS[0]!.value,
  fieldValues: {},
  rawArgJson: ""
};

export interface ActivationWindow {
  nextHeight: bigint;
  minDelay: number | string;
  earliest: bigint;
}

/** The earliest block a scheduled change may name, or null until the node reports it. */
export function activationWindow(
  overview: GovernanceOverview | undefined,
  { template, emergency }: Pick<ProposalDraft, "template" | "emergency">,
): ActivationWindow | null {
  const latestHeight = overview?.chain.latestHeight;
  const minDelay = activationDelay(overview?.governance, template, emergency);
  if (latestHeight == null || minDelay == null) return null;
  const nextHeight = BigInt(latestHeight) + 1n;
  return { nextHeight, minDelay, earliest: nextHeight + BigInt(minDelay) };
}

function activationDelay(
  governance: GovernanceOverview["governance"] | undefined,
  template: Template,
  emergency: boolean,
) {
  if (template === "protocol_upgrade") {
    return emergency ? governance?.emergencyUpgradeDelayBlocks : governance?.minUpgradeDelayBlocks;
  }
  return emergency ? governance?.emergencyPatchDelayBlocks : governance?.minPatchDelayBlocks;
}

type CallBuilder = (draft: ProposalDraft, contracts: GovernanceContracts, earliest: bigint | null) => ProposalCall;

const CALL_BUILDERS: Record<Template, CallBuilder> = {
  contract_call: (draft, { governanceContract }) => ({
    contract: governanceContract,
    function: "propose_contract_call",
    kwargs: {
      target_contract: required(draft.targetContract, "Target contract"),
      target_function: required(draft.targetFunction, "Target function"),
      kwargs: parseJsonObject(draft.kwargsJson, "Arguments"),
      summary: draft.summary
    }
  }),
  state_patch: (draft, { governanceContract }, earliest) => {
    requireCurrentBundle(draft);
    const patchId = required(draft.patchId, "Patch id");
    const bundleHash = required(draft.bundleHash, "Bundle hash");
    const height = parseActivationHeight(draft.activationHeight, earliest);
    requireBundleIdentity(draft.hashedBundle, bundleHash, patchId, height);
    return {
      contract: governanceContract,
      function: "propose_state_patch",
      kwargs: {
        patch_id: patchId,
        bundle_hash: bundleHash,
        activation_height: parseContractJson(height.toString()),
        summary: draft.summary,
        uri: draft.uri,
        emergency: draft.emergency
      }
    };
  },
  protocol_upgrade: (draft, { governanceContract }, earliest) => ({
    contract: governanceContract,
    function: "propose_protocol_upgrade",
    kwargs: {
      protocol: parseProtocol(draft.protocol),
      components: parseComponents(draft.componentsJson),
      activation_height: parseContractJson(parseActivationHeight(draft.activationHeight, earliest).toString()),
      summary: draft.summary,
      uri: draft.uri,
      emergency: draft.emergency
    }
  }),
  protocol_cancel: (draft, { governanceContract }) => ({
    contract: governanceContract,
    function: "propose_protocol_cancel",
    kwargs: { protocol: parseProtocol(draft.protocol), summary: draft.summary, emergency: draft.emergency }
  }),
  validator_vote: (draft, { membershipContract }) => {
    const spec = getVoteTypeSpec(draft.voteType);
    if (!spec) throw new Error("Unknown vote type");
    return {
      contract: membershipContract,
      function: "propose_vote",
      kwargs: { type_of_vote: spec.value, arg: buildValidatorArg(spec, draft.fieldValues, draft.rawArgJson) }
    };
  }
};

export type CallPreview = { call: ProposalCall; problem: null } | { call: null; problem: string };

/** The exact call a draft would sign, or the first thing still missing from it. */
export function previewCall(
  draft: ProposalDraft,
  contracts: GovernanceContracts,
  earliest: bigint | null,
): CallPreview {
  try {
    return { call: CALL_BUILDERS[draft.template](draft, contracts, earliest), problem: null };
  } catch (error) {
    return { call: null, problem: error instanceof Error ? error.message : "invalid input" };
  }
}

/** Hash the pasted bundle and take the patch id and height from the same text. */
export function adoptBundle(bundleJson: string) {
  const bundle = parseStatePatchBundle(bundleJson);
  const bundleHash = computeStatePatchBundleHash(bundle);
  const patchId = bundle.patch_id;
  const activationHeight = String(bundle.activation_height);
  return {
    bundleHash,
    patchId,
    activationHeight,
    hashedBundle: { source: bundleJson, hash: bundleHash, patchId, activationHeight }
  };
}

function required(value: string, label: string): string {
  const text = value.trim();
  if (!text) throw new Error(`${label} is required`);
  return text;
}

function requireCurrentBundle({ bundleJson, bundleHash, hashedBundle }: ProposalDraft): void {
  if (bundleJson.trim() && (hashedBundle?.source !== bundleJson || hashedBundle.hash !== bundleHash.trim())) {
    throw new Error("Compute the hash for the current bundle or clear the JSON to enter a hash manually.");
  }
}

function requireBundleIdentity(bundle: HashedBundle | null, hash: string, patchId: string, height: bigint): void {
  if (bundle?.hash === hash && (bundle.patchId !== patchId || bundle.activationHeight !== height.toString())) {
    throw new Error("Patch id and activation height must match the bundle used to compute this hash.");
  }
}
