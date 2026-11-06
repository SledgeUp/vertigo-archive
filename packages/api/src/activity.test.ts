import { it, expect } from "vitest";
import { activityPage, ActivityService } from "./activity";
it("paginates within the same block without skipping or repeating logs", () => {
  const items = Array.from({ length: 45 }, (_, logIndex) => ({
    kind: "resolution",
    blockNumber: 100n,
    logIndex,
    transactionHash: "0x01",
    eventId: 0,
    outcome: 1,
  })) as any;
  const first = activityPage(items, 90n, 2147483647, 100n, 80n);
  expect(first.items).toHaveLength(30);
  expect(first.nextCursor).toBe("100:15");
  const second = activityPage(items, 90n, 15, 100n, 80n);
  expect(second.items).toHaveLength(15);
  expect(second.nextCursor).toBe("89:2147483647");
  expect(
    new Set([...first.items, ...second.items].map((i) => i.logIndex)).size,
  ).toBe(45);
});
it("can continue past empty windows and stops at deployment", () => {
  expect(activityPage([], 90n, 99, 100n, 80n).nextCursor).toBe("89:2147483647");
  expect(activityPage([], 80n, 99, 90n, 80n).nextCursor).toBeNull();
});
it("rejects malformed cursors before making RPC calls", async () => {
  const s = new ActivityService({} as any);
  for (const c of ["-1:0", "123", "1:NaN", "1:2:3"])
    await expect(s.read("mumbai", c)).rejects.toMatchObject({
      code: "INVALID_CURSOR",
    });
});
