import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { encodeAbiParameters, keccak256 } from "viem";
import {
  LopmmMarket,
  WAD,
  apportion,
  subsets,
  eventIds,
} from "../../lopmm-core/dist/index.js";

const seed = 20261106,
  total = 10000,
  batchSize = 100;
let randomState = seed >>> 0;
const random = () =>
  (randomState = (Math.imul(1664525, randomState) + 1013904223) >>> 0);
const configAbi = {
  type: "tuple",
  components: [
    { name: "eventCount", type: "uint8" },
    { name: "liquidityWad", type: "uint128" },
    { name: "feeBps", type: "uint16" },
    { name: "floorWad", type: "uint64" },
  ],
};
const previewAbi = {
  type: "tuple",
  components: [
    { name: "subsets", type: "uint16[]" },
    { name: "targetWad", type: "uint256[]" },
    { name: "quoteAfterWad", type: "uint256[]" },
    { name: "deltasWad", type: "uint128[][]" },
    { name: "nextBlocksWad", type: "uint128[][]" },
    { name: "costsWad", type: "uint256[]" },
    { name: "costWad", type: "uint256" },
    { name: "premiumUsdc", type: "uint256" },
    { name: "feeUsdc", type: "uint256" },
    { name: "totalPaymentUsdc", type: "uint256" },
    { name: "payoutsWad", type: "uint256[]" },
    { name: "payoutsUsdc", type: "uint256[]" },
    { name: "netUsdc", type: "int256[]" },
    { name: "maximumPayoutUsdc", type: "uint256" },
    { name: "noOp", type: "bool" },
    { name: "status", type: "uint8" },
  ],
};
const caseAbi = {
  type: "tuple[]",
  components: [
    { name: "mode", type: "uint8" },
    { ...configAbi, name: "config" },
    { name: "mask", type: "uint16" },
    { name: "blocks", type: "uint128[][]" },
    { name: "target", type: "uint256[]" },
    { name: "side", type: "uint8" },
    { name: "requested", type: "uint256" },
    { name: "expectedHash", type: "bytes32" },
    { name: "boundsMax", type: "uint256" },
  ],
};
const output = fileURLToPath(
  new URL(
    "../../contracts/test/fixtures/generated/lopmm-parity/",
    import.meta.url,
  ),
);
mkdirSync(output, { recursive: true });
let market, previous;
let batch = [];
const files = [];
let distributionCount = 0,
  orderCount = 0,
  gradedCount = 0,
  noOpCount = 0;
const eventCounts = new Set(),
  legCounts = new Set();
for (let i = 0; i < total; i++) {
  if (i % 32 === 0) {
    market = new LopmmMarket({
      engineId: "solidity-parity",
      eventCount: 1 + (random() % 8),
      liquidityWad: BigInt(1 + (random() % 100)) * WAD,
      feeBps: BigInt(random() % 301),
    });
    previous = undefined;
  }
  const ids = Array.from({ length: market.eventCount }, (_, i) => i);
  for (let j = ids.length - 1; j > 0; j--) {
    const k = random() % (j + 1);
    [ids[j], ids[k]] = [ids[k], ids[j]];
  }
  const count = 1 + (random() % Math.min(3, ids.length));
  let mask = ids.slice(0, count).reduce((m, id) => m | (1 << id), 0);
  let target = apportion(
    Array.from({ length: 2 ** count }, () => BigInt(500 + (random() % 501))),
    WAD,
  );
  // Mode 1: proportional order; mode 2: graded order (every other order case).
  let mode = i % 3 === 0 ? (Math.floor(i / 3) % 2 === 1 ? 2 : 1) : 0,
    side = random() % 2 ** count,
    requested = 0n;
  if (mode !== 0) {
    market.targetRule = mode === 2 ? "graded" : "proportional";
    const b = market.bounds(mask, side);
    requested =
      !b.available || i % 19 === 0
        ? b.currentProbabilityWad
        : b.minimumPaidTargetWad +
          ((b.maximumTargetWad - b.minimumPaidTargetWad) *
            BigInt(random() % 1001)) /
            1000n;
  }
  if (i % 11 === 0 && previous)
    ({ mask, target, mode, side, requested } = previous);
  market.targetRule = mode === 2 ? "graded" : "proportional";
  let boundsMax = 0n;
  if (mode === 2) {
    const gb = market.bounds(mask, side);
    boundsMax = gb.available ? gb.maximumTargetWad : 0n;
  }
  const before = market.snapshot();
  const selected = subsets(mask, market.eventCount);
  const getBooks = (snapshot) =>
    selected.map(
      (s) =>
        snapshot.blocks.find((b) => b.mask === s)?.valuesWad ??
        Array(2 ** eventIds(s, market.eventCount).length).fill(0n),
    );
  const blocks = getBooks(before);
  const actual =
    mode !== 0
      ? market.tradeOrder(mask, side, requested)
      : market.tradeDistribution(mask, target);
  market.targetRule = "proportional";
  const result = {
    subsets: selected,
    targetWad: actual.targetWad,
    quoteAfterWad: actual.quoteAfterWad,
    deltasWad: actual.subtrades.map((s) => s.deltasWad),
    nextBlocksWad: getBooks(actual.nextSnapshot),
    costsWad: actual.subtrades.map((s) => s.costWad),
    costWad: actual.costWad,
    premiumUsdc: actual.premiumUsdc,
    feeUsdc: actual.feeUsdc,
    totalPaymentUsdc: actual.totalPaymentUsdc,
    payoutsWad: actual.payoutTable.map((r) => r.payoutWad),
    payoutsUsdc: actual.payoutTable.map((r) => r.payoutUsdc),
    netUsdc: actual.payoutTable.map((r) => r.netUsdc),
    maximumPayoutUsdc: actual.maximumPayoutUsdc,
    noOp: actual.noOp,
    status: { "no-op": 0, dust: 1, priced: 2 }[actual.status],
  };
  const expectedHash = keccak256(encodeAbiParameters([previewAbi], [result]));
  const config = {
    eventCount: before.eventCount,
    liquidityWad: before.liquidityWad,
    feeBps: before.feeBps,
    floorWad: before.probabilityFloorWad,
  };
  batch.push({
    mode,
    config,
    mask,
    blocks,
    target,
    side,
    requested,
    expectedHash,
    boundsMax,
  });
  if (mode === 2) gradedCount++;
  if (mode) orderCount++;
  else distributionCount++;
  if (actual.noOp) noOpCount++;
  eventCounts.add(before.eventCount);
  legCounts.add(eventIds(mask, before.eventCount).length);
  previous = { mode, mask, target, side, requested };
  if (batch.length === batchSize) {
    const name = `batch-${String(files.length).padStart(3, "0")}.bin`;
    const bytes = Buffer.from(
      encodeAbiParameters([caseAbi], [batch]).slice(2),
      "hex",
    );
    writeFileSync(output + name, bytes);
    files.push({
      name,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    });
    batch = [];
  }
}
const manifest = {
  seed,
  total,
  batchSize,
  batches: files.length,
  distributionCount,
  orderCount,
  gradedCount,
  noOpCount,
  eventCounts: [...eventCounts].sort(),
  legCounts: [...legCounts].sort(),
  fields:
    "exact ABI hash of all preview fields, including next selected blocks and rounded money",
  files,
};
writeFileSync(
  output + "manifest.json",
  JSON.stringify(manifest, null, 2) + "\n",
);
console.log(
  JSON.stringify({
    ...manifest,
    files: `${files.length} generated batches (ignored)`,
  }),
);
