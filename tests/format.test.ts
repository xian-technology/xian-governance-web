import { describe, expect, it } from "vitest";

import { extractUrls, isExpiringSoon, isPastExpiry, titleFromPayload } from "../src/shared/format";

describe("titleFromPayload", () => {
  it("describes contract calls", () => {
    expect(
      titleFromPayload("contract_call", "contract_call", {
        target_contract: "currency",
        target_function: "transfer"
      }),
    ).toBe("currency.transfer");
  });

  it("describes state patches", () => {
    expect(
      titleFromPayload("state_patch", "state_patch", { patch_id: "fix-balances" }),
    ).toBe("State patch fix-balances");
  });

  it("describes protocol upgrades and cancellations", () => {
    expect(titleFromPayload("protocol_upgrade", "protocol_upgrade", { protocol: 2 })).toBe(
      "Upgrade to protocol 2",
    );
    expect(titleFromPayload("protocol_cancel", "protocol_cancel", { protocol: 2 })).toBe(
      "Cancel upgrade to protocol 2",
    );
  });

  it("describes a slash_member validator vote from its arg", () => {
    const title = titleFromPayload("validator_vote", "slash_member", {
      member: "abcdef0123456789",
      slash_bps: 500
    });
    expect(title).toContain("Slash validator");
    expect(title).toContain("500 bps");
  });

  it("summarizes update_policy fields", () => {
    const title = titleFromPayload("validator_vote", "update_policy", {
      max_validators: 12,
      power_mode: "requested"
    });
    expect(title.startsWith("Update policy")).toBe(true);
    expect(title).toContain("max_validators=12");
  });

  it("renders a topic vote", () => {
    expect(
      titleFromPayload("validator_vote", "topic_vote", { topic: "Increase rewards" }),
    ).toBe("Topic: Increase rewards");
  });
});

describe("extractUrls", () => {
  it("pulls http(s) links from free text and trims trailing punctuation", () => {
    expect(
      extractUrls("See https://github.com/xian/governance/pull/12, and http://example.com."),
    ).toEqual([
      "https://github.com/xian/governance/pull/12",
      "http://example.com/"
    ]);
  });

  it("ignores non-http URIs", () => {
    expect(extractUrls("ipfs://abc and ftp://host/file")).toEqual([]);
  });

  it("returns an empty array for empty input", () => {
    expect(extractUrls(null)).toEqual([]);
    expect(extractUrls("")).toEqual([]);
  });
});

describe("proposal expiry windows", () => {
  const now = Date.parse("2026-01-10T00:00:00Z");
  it("counts only open proposals expiring within 48 hours as expiring soon", () => {
    expect(isExpiringSoon("2026-01-11T00:00:00Z", now)).toBe(true);
    expect(isExpiringSoon("2026-01-09T23:59:00Z", now)).toBe(false);
    expect(isExpiringSoon("2026-01-13T00:00:00Z", now)).toBe(false);
    expect(isExpiringSoon(null, now)).toBe(false);
    expect(isPastExpiry("2026-01-10T00:00:00Z", now)).toBe(true);
    expect(isPastExpiry("2026-01-10T00:00:01Z", now)).toBe(false);
  });

  it("preserves microseconds around both expiry boundaries", () => {
    const expiresAt = "2026-01-10T01:00:00.000001+01:00";
    expect(isPastExpiry(expiresAt, now)).toBe(false);
    expect(isPastExpiry(expiresAt, now + 1)).toBe(true);
    expect(isExpiringSoon(expiresAt, now)).toBe(true);
    expect(isExpiringSoon("2026-01-12T00:00:00Z", now)).toBe(true);
    expect(isExpiringSoon("2026-01-12T00:00:00.000001Z", now)).toBe(false);
  });
});
