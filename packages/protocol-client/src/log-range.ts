/** Providers cap eth_getLogs ranges differently. Split only range-limit failures;
 * never turn an unavailable range into an empty, apparently successful result. */
export async function readLogRange<T>(read: (from: bigint, to: bigint) => Promise<T[]>, from: bigint, to: bigint): Promise<T[]> {
  try { return await read(from, to); }
  catch (error) {
    const message = String((error as { details?: string }).details || (error as Error).message).toLowerCase();
    const rangeLimit = /block range|range limit|too many results|response size|limited to.*blocks|maximum.*blocks|query returned more/.test(message);
    if (!rangeLimit || from >= to) throw error;
    const middle = (from + to) / 2n;
    const left = await readLogRange(read, from, middle);
    return [...left, ...await readLogRange(read, middle + 1n, to)];
  }
}
