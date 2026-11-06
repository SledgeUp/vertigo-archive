import { erc20Abi, type Address, type Hex } from "viem";
import {
  capacityGateAbi,
  lopmmEngineAbi,
  vertigoFactoryAbi,
  vertigoPositionsAbi,
  vertigoRegistryAbi,
} from "@vertigo/protocol-client/abi";
import { addresses, publicClient } from "./config";

export interface EventView {
  id: number;
  defined: boolean;
  text: string;
  criteriaHash: Hex;
  closesAt: number;
  resolved: boolean;
  outcome: number;
  resolver: Address;
  /** 0 open, 1 closed, 2 resolved. */
  state: number;
  /** Current Yes probability (WAD) from the engine's own book. */
  yesWad: bigint | null;
}

export interface EngineView {
  index: number;
  name: string;
  engine: Address;
  positions: Address;
  admin: Address;
  owner: Address;
  ensNode: Hex;
  promotional: boolean;
  eventCount: number;
  liquidityWad: bigint;
  feeBps: number;
  stateVersion: bigint;
  reservedUsdc: bigint;
  balanceUsdc: bigint;
  nextPositionId: bigint;
  members: Address[];
  events: EventView[];
  /** 0 = 1inch only, 1 = Uniswap v4 only, 2 = both. Pre-venue engines read as 0. */
  venueMode: 0 | 1 | 2;
  uniswapHook: Address | null;
}

const ZERO = "0x0000000000000000000000000000000000000000000000000000000000000000";

async function loadEvents(engine: Address, eventCount: number): Promise<EventView[]> {
  const ids = Array.from({ length: eventCount }, (_, i) => i);
  return Promise.all(
    ids.map(async (id) => {
      const [info, state] = await publicClient.readContract({
        address: engine,
        abi: lopmmEngineAbi,
        functionName: "eventInfo",
        args: [id],
      });
      const defined = info.criteriaHash !== ZERO;
      const [text, yesWad] = await Promise.all([
        defined && addresses.registry
          ? publicClient
              .readContract({
                address: addresses.registry,
                abi: vertigoRegistryAbi,
                functionName: "eventText",
                args: [engine, id],
              })
              .catch(() => "")
          : Promise.resolve(""),
        defined
          ? publicClient
              .readContract({ address: engine, abi: lopmmEngineAbi, functionName: "quote", args: [1 << id] })
              .then((q) => q[1] ?? null)
              .catch(() => null)
          : Promise.resolve(null),
      ]);
      return {
        id,
        defined,
        text,
        criteriaHash: info.criteriaHash,
        closesAt: Number(info.closesAt),
        resolved: info.resolved,
        outcome: info.outcome,
        resolver: info.resolver,
        state,
        yesWad,
      };
    }),
  );
}

export async function loadEngines(): Promise<EngineView[]> {
  const count = await publicClient.readContract({
    address: addresses.factory,
    abi: vertigoFactoryAbi,
    functionName: "squadCount",
  });
  return Promise.all(
    Array.from({ length: Number(count) }, async (_, index) => {
      const squad = await publicClient.readContract({
        address: addresses.factory,
        abi: vertigoFactoryAbi,
        functionName: "squadAt",
        args: [BigInt(index)],
      });
      const read = <F extends "owner" | "eventCount" | "liquidityWad" | "feeBps" | "stateVersion" | "reservedUsdc">(
        functionName: F,
      ) => publicClient.readContract({ address: squad.engine, abi: lopmmEngineAbi, functionName });
      const [owner, eventCount, liquidityWad, feeBps, stateVersion, reservedUsdc, balanceUsdc, nextPositionId, members] =
        await Promise.all([
          read("owner"),
          read("eventCount"),
          read("liquidityWad"),
          read("feeBps"),
          read("stateVersion"),
          read("reservedUsdc"),
          publicClient.readContract({
            address: addresses.collateral,
            abi: erc20Abi,
            functionName: "balanceOf",
            args: [squad.engine],
          }),
          publicClient.readContract({ address: squad.positions, abi: vertigoPositionsAbi, functionName: "nextId" }),
          addresses.registry
            ? publicClient
                .readContract({
                  address: addresses.registry,
                  abi: vertigoRegistryAbi,
                  functionName: "members",
                  args: [squad.engine],
                })
                .then((list) => [...list])
            : Promise.resolve([] as Address[]),
        ]);
      return {
        index,
        name: squad.name,
        engine: squad.engine,
        positions: squad.positions,
        admin: squad.admin,
        owner,
        ensNode: squad.ensNode,
        promotional: squad.promotional,
        eventCount,
        liquidityWad,
        feeBps,
        stateVersion,
        reservedUsdc,
        balanceUsdc,
        nextPositionId,
        members,
        events: await loadEvents(squad.engine, eventCount),
        ...(await loadVenue(squad.engine)),
      } satisfies EngineView;
    }),
  );
}

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

async function loadVenue(engine: Address): Promise<{ venueMode: 0 | 1 | 2; uniswapHook: Address | null }> {
  const [mode, hook] = await Promise.all([
    publicClient.readContract({ address: engine, abi: lopmmEngineAbi, functionName: "venueMode" }).catch(() => 0),
    publicClient
      .readContract({ address: engine, abi: lopmmEngineAbi, functionName: "uniswapHook" })
      .catch(() => ZERO_ADDRESS as Address),
  ]);
  return {
    venueMode: (mode > 2 ? 0 : mode) as 0 | 1 | 2,
    uniswapHook: hook.toLowerCase() === ZERO_ADDRESS ? null : hook,
  };
}

const IMPLEMENTATION_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";

async function proxyImplementation(proxy: Address): Promise<Address> {
  const raw = await publicClient.getStorageAt({ address: proxy, slot: IMPLEMENTATION_SLOT });
  return `0x${(raw ?? "0x").slice(-40)}` as Address;
}

const beaconAbi = [
  { type: "function", name: "implementation", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "owner", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  {
    type: "function",
    name: "upgradeTo",
    stateMutability: "nonpayable",
    inputs: [{ name: "newImplementation", type: "address" }],
    outputs: [],
  },
] as const;
export { beaconAbi };

export interface SystemView {
  gateOwner: Address;
  gateSigner: Address;
  gatePaused: boolean;
  promotionalCap: bigint;
  factoryOwner: Address;
  registryOwner: Address | null;
  engineBeacon: { implementation: Address; owner: Address };
  positionsBeacon: { implementation: Address; owner: Address };
  gateImplementation: Address;
  factoryImplementation: Address;
  registryImplementation: Address | null;
}

export async function loadSystem(): Promise<SystemView> {
  const gate = (f: "owner" | "signer" | "paused" | "promotionalCap") =>
    publicClient.readContract({ address: addresses.gate, abi: capacityGateAbi, functionName: f });
  const beacon = (address: Address) =>
    Promise.all([
      publicClient.readContract({ address, abi: beaconAbi, functionName: "implementation" }),
      publicClient.readContract({ address, abi: beaconAbi, functionName: "owner" }),
    ]).then(([implementation, owner]) => ({ implementation, owner }));
  const [gateOwner, gateSigner, gatePaused, promotionalCap, factoryOwner, registryOwner, engineBeacon, positionsBeacon] =
    await Promise.all([
      gate("owner") as Promise<Address>,
      gate("signer") as Promise<Address>,
      gate("paused") as Promise<boolean>,
      gate("promotionalCap") as Promise<bigint>,
      publicClient.readContract({ address: addresses.factory, abi: vertigoFactoryAbi, functionName: "owner" }),
      addresses.registry
        ? publicClient.readContract({ address: addresses.registry, abi: vertigoRegistryAbi, functionName: "owner" })
        : Promise.resolve(null),
      beacon(addresses.engineBeacon),
      beacon(addresses.positionsBeacon),
    ]);
  const [gateImplementation, factoryImplementation, registryImplementation] = await Promise.all([
    proxyImplementation(addresses.gate),
    proxyImplementation(addresses.factory),
    addresses.registry ? proxyImplementation(addresses.registry) : Promise.resolve(null),
  ]);
  return {
    gateOwner,
    gateSigner,
    gatePaused,
    promotionalCap,
    factoryOwner,
    registryOwner,
    engineBeacon,
    positionsBeacon,
    gateImplementation,
    factoryImplementation,
    registryImplementation,
  };
}
