// Python's rounding and median, so the ports match the desktop service exactly.

/** round(x): nearest integer, ties to even. */
export function pyRound(x: number): number {
  if (Math.abs(x % 1) === 0.5) return 2 * Math.round(x / 2) || 0;
  return Math.round(x) || 0;
}

/** round(x, digits): Python rounds the exact binary value, ties to even. */
export function pyRoundTo(x: number, digits: number): number {
  // Only an odd multiple of 1/2^(digits+1) sits exactly between two results.
  const scaled = x * 2 ** (digits + 1);
  if (Number.isInteger(scaled) && scaled % 2) {
    const power = 10 ** digits;
    return pyRound(x * power) / power;
  }
  return Number(x.toFixed(digits)) || 0;
}
export const pyRound1 = (x: number) => pyRoundTo(x, 1);

/** statistics.median */
export function median(values: Iterable<number>): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) throw Error("no median for empty data");
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** statistics.mean: the exact sum, rounded once. A plain loop can differ in the
 * last digit, which is enough to land on the other side of a threshold. */
export function mean(values: readonly number[]): number {
  if (!values.length) throw Error("mean requires at least one data point");
  let sum = 0n;
  for (const v of values) sum += BigInt(Math.trunc(v * 2 ** 200));
  const size = BigInt(values.length);
  const scaled = (sum < 0n ? -sum : sum) << 64n;
  // A sticky low bit keeps the final conversion to a double correctly rounded.
  const quotient = Number((scaled / size) | (scaled % size ? 1n : 0n)) / 2 ** 264;
  return sum < 0n ? -quotient : quotient;
}
