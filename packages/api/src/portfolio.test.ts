import { it, expect } from "vitest";
import { readPortfolio } from "./portfolio";
it("collects every page across pools and keeps duplicate numeric NFT IDs distinct", async () => {
  const engines = [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
  ];
  const live = {
    squads: async () => {},
    engines: () => engines,
    positions: async (id: string, _wallet: string, cursor: number) => ({
      positions: [
        {
          engine: id,
          positionId: cursor,
          status: id === "a" ? "open" : "claimed",
        },
      ],
      nextCursor: cursor === 1 ? 2 : null,
    }),
  };
  const p = await readPortfolio(live as any, "0x01");
  expect(p.positions).toHaveLength(4);
  expect(p.openCount).toBe(2);
  expect(p.failedSquads).toEqual([]);
  expect(
    p.positions
      .filter((p) => p.positionId === 1)
      .map((p) => p.squadName)
      .sort(),
  ).toEqual(["A", "B"]);
});
it("reports a failed pool explicitly and discards its incomplete pages", async () => {
  const live = {
    squads: async () => {},
    engines: () => [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
    ],
    positions: async (id: string, _wallet: string, cursor: number) => {
      if (id === "a" && cursor === 2) throw Error("RPC unavailable");
      return {
        positions: [{ engine: id, positionId: 1, status: "open" }],
        nextCursor: id === "a" ? 2 : null,
      };
    },
  };
  const p = await readPortfolio(live as any, "0x01");
  expect(p.failedSquads).toEqual(["A"]);
  expect(p.positions).toHaveLength(1);
  expect(p.openCount).toBe(1);
});
