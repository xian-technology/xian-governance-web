import { describe, expect, it } from "vitest";

import { parseActivationHeight, parseJsonObject } from "../src/client/proposalInputs";
import { PROTOCOL_COMPONENTS, parseComponents, parseProtocol } from "../src/client/protocolProposal";

const components = Object.fromEntries(PROTOCOL_COMPONENTS.map((name) => [name, `${name}-2`]));

describe("protocol number", () => {
  it.each(["", "0", "1", "-2", "2.5", "2x", "1e3"])("refuses %j", (value) => {
    expect(() => parseProtocol(value)).toThrow("Protocol number must be a whole number of at least 2");
  });

  it("accepts the first upgrade", () => {
    expect(parseProtocol(" 2 ")).toBe(2);
  });
});

describe("protocol components", () => {
  it("accepts exactly the eight components", () => {
    expect(parseComponents(JSON.stringify(components))).toEqual(components);
  });

  it("names the components that are missing or unknown", () => {
    const { state_root: _dropped, ...rest } = components;
    expect(() => parseComponents(JSON.stringify({ ...rest, stateroot: "v5" }))).toThrow(
      "Components must be exactly the eight protocol components (missing: state_root; unknown: stateroot).",
    );
    expect(() => parseComponents(JSON.stringify(rest))).toThrow("(missing: state_root).");
    expect(() => parseComponents(JSON.stringify({ ...components, extra: "1" }))).toThrow("(unknown: extra).");
  });

  it.each([12, "", null])("refuses %j as a component value", (value) => {
    expect(() => parseComponents(JSON.stringify({ ...components, set_codec: value }))).toThrow(
      "Component set_codec must be non-empty text.",
    );
  });
});

describe("shared proposal inputs", () => {
  it("names the field when JSON is malformed or not an object", () => {
    expect(() => parseJsonObject("{", "Components")).toThrow("Components must be valid JSON");
    expect(() => parseJsonObject("[]", "Kwargs")).toThrow("Kwargs must be a JSON object");
    expect(() => parseJsonObject("null", "Kwargs")).toThrow("Kwargs must be a JSON object");
  });

  it.each(["", "0", "-1", "1.5"])("refuses %j as an activation height", (value) => {
    expect(() => parseActivationHeight(value, null)).toThrow("Activation height must be a positive integer");
  });

  it("keeps heights beyond the safe integer range exact", () => {
    expect(parseActivationHeight("9007199254740993", null)).toBe(9007199254740993n);
  });
});
