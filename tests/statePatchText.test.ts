import { describe, expect, it } from "vitest";
import fixtures from "./fixtures/state-patch-node.json";
import { computeStatePatchBundleHash, parseStatePatchBundle } from "../src/shared/statePatchHash";

describe("original bundle JSON", () => {
  it.each(fixtures.filter(fixture => "hash" in fixture))("matches node loader hash for $source", ({source, hash}) => {
    expect(computeStatePatchBundleHash(parseStatePatchBundle(source))).toBe(hash);
  });
  it.each(fixtures.filter(fixture => "rejected" in fixture))("rejects like the node loader $source", ({source}) => {
    expect(() => parseStatePatchBundle(source)).toThrow(/^V2 .*JSON/);
  });
  const bundle = {version: 1, patch_id: "valid-patch", activation_height: 12, changes: [{key: "con_x.value", value: 1}]};
  it.each([0, -1, 1.2, null])("rejects invalid activation height %s", height => {
    expect(() => parseStatePatchBundle(JSON.stringify({...bundle, activation_height: height}))).toThrow();
  });
  it("rejects duplicate change keys", () => {
    expect(() => parseStatePatchBundle({...bundle, changes: [...bundle.changes, ...bundle.changes]})).toThrow(/duplicate/);
  });
  it.each(["", "bad id", "Xxx"])("rejects invalid patch id %s", patch_id => {
    expect(() => parseStatePatchBundle({...bundle, patch_id})).toThrow();
  });
  it.each(["con_x.__code__", "con_x.__xian_ir_v1__"])("rejects direct artifact patch %s", key => {
    expect(() => parseStatePatchBundle({...bundle, changes: [{key, value: "x"}]})).toThrow();
  });
  it("keeps JSON duplicate member last-value semantics like the node", () => {
    const source = JSON.stringify(bundle).replace('"value":1', '"value":0,"value":1');
    expect(computeStatePatchBundleHash(parseStatePatchBundle(source))).toBe(computeStatePatchBundleHash(parseStatePatchBundle(bundle)));
  });
});

it.each(['{"x":01}', '{"x":1,}', '[1,]', '{"x":NaN}', '{"x":1e999}', '{"x":"\\q"}', 'null garbage'])("rejects malformed or non-finite input %s", source => {
  expect(() => parseStatePatchBundle(source)).toThrow();
});
it("does not treat a JSON __proto__ member as an inherited setting", () => {
  const source = '{"version":1,"patch_id":"valid-patch","activation_height":12,"changes":[{"key":"con_x.value","value":{"__proto__":{"polluted":true}}}]}';
  expect(computeStatePatchBundleHash(parseStatePatchBundle(source))).toHaveLength(64);
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
});
it("rejects deeply nested input before recursion exhausts the browser stack", () => {
  expect(() => parseStatePatchBundle('['.repeat(130)+'0'+']'.repeat(130))).toThrow(/deeply/);
});

describe("source patch comments", () => {
  const bundle = {version: 1, patch_id: "plain-source", activation_height: 500};
  const source = {key: "con_demo.__source__", value: "@export\ndef check():\n    return 17\n"};

  it.each([null, false, 1, {b: 2, a: 1}, {a: 1, b: 2}, ["text"]].map(comment => ({comment})))(
    "rejects a non-text comment %j before parsing or hashing",
    ({comment}) => {
      const input = {...bundle, changes: [{...source, comment}]};
      expect(() => parseStatePatchBundle(JSON.stringify(input))).toThrow(/source patch comment/i);
      expect(() => parseStatePatchBundle(input)).toThrow(/source patch comment/i);
      expect(() => computeStatePatchBundleHash(input)).toThrow(/source patch comment/i);
    }
  );

  // Hash vectors from xian.utils.state_patches.StatePatchManager.
  it("preserves node hashes for omitted, empty and Unicode source comments", () => {
    const hash = (change: typeof source & {comment?: string}) =>
      computeStatePatchBundleHash(parseStatePatchBundle(JSON.stringify({...bundle, changes: [change]})));
    expect(hash(source)).toBe("02893c03beffba561db81a27bfa19754b68714ffd067754dda8bca9fa6f8ec19");
    expect(hash({...source, comment: ""})).toBe(hash(source));
    expect(hash({...source, comment: "Déjà vu — α\n🌍"})).toBe(
      "21125e77d26557476a4eabf22400ef513a2148c43e3c446a50026b9ba968f9e8"
    );
  });

  it("keeps structured comments on ordinary state keys with a source-like suffix", () => {
    const change = {...source, key: "con_demo.map:abc.__source__", comment: {b: 2, a: 1}};
    expect(computeStatePatchBundleHash(parseStatePatchBundle({...bundle, changes: [change]}))).toBe(
      "ff68df749901d36b3e3643a401a95ff352d6711b23e4b1a3513ffd38ff3d6e74"
    );
  });
});
