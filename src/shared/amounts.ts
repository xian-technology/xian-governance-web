/** Decimal places of an amount on the chain. */
const DECIMALS = 30;

type Amount = number | string | null | undefined;

/** A plain decimal amount as an integer of its smallest unit, or null when it is none. */
export function amountUnits(amount: Amount): bigint | null {
  const match = /^(-?\d+)(?:\.(\d{1,30}))?$/.exec(String(amount ?? ""));
  return match && BigInt(match[1]! + (match[2] ?? "").padEnd(DECIMALS, "0"));
}

/** The exact sum of plain decimal amounts. */
export function sumAmounts(amounts: Amount[]): string {
  const units = amounts.reduce((sum, amount) => sum + (amountUnits(amount) ?? 0n), 0n);
  const digits = String(units).padStart(DECIMALS + 1, "0");
  return `${digits.slice(0, -DECIMALS)}.${digits.slice(-DECIMALS)}`.replace(/\.?0+$/, "");
}

/** Which share of `whole` a part is, rounded down, or null when that says nothing. */
export function sharePercent(part: Amount, whole: Amount): string | null {
  const [units, total] = [amountUnits(part), amountUnits(whole)];
  if (units === null || total === null || total <= 0n) return null;
  const hundredths = (units * 10_000n) / total;
  return hundredths > 0n ? `${Number(hundredths) / 100}%` : "less than 0.01%";
}
