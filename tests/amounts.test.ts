import { expect, it } from "vitest";

import { amountUnits, sharePercent } from "../src/shared/amounts";

it.each([
  [100, 100n * 10n ** 30n],
  ["0.000000000000000000000000000001", 1n],
  ["100000000000000000000000.5", 1000000000000000000000005n * 10n ** 29n],
  ["-2.5", -25n * 10n ** 29n]
])("reads %s exactly", (amount, units) => {
  expect(amountUnits(amount)).toBe(units);
});

it.each(["", "1e6", "abc", "1.2.3", "0.0000000000000000000000000000001", null, undefined])(
  "does not guess the amount %s", (amount) => {
    expect(amountUnits(amount)).toBeNull();
  });

it.each([
  ["50", "200", "25%"],
  ["200", "200", "100%"],
  ["199.999", "200", "99.99%"],
  ["1", "1000000", "less than 0.01%"],
  ["300", "200", "150%"],
  ["1", "3", "33.33%"],
  ["1", 0, null],
  ["1", null, null]
])("says that %s of %s is %s", (part, whole, share) => {
  expect(sharePercent(part, whole)).toBe(share);
});
