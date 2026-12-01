import {
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  erc20Abi,
  parseAbi,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem';
import { lopmmEngineAbi, vertigoUniswapHookAbi } from './abi.js';
import { encodeCapacityAuth, type CapacityAuthorization, type TransactionRequest } from './core.js';
import { encodeTradeArgs } from './trade.js';
import type { AmountQuoteResult } from './amount-trade.js';

/** Official Uniswap v4 deployments on Ethereum Sepolia. */
export const UNISWAP_SEPOLIA = {
  poolManager: '0xE03A1074c86CFeDd5C142C4F04F1a1536e203543',
  universalRouter: '0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b',
  permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3',
} as const satisfies Record<string, Address>;

/** engine.venueMode: 0 = 1inch Aqua/SwapVM only, 1 = Uniswap v4 only, 2 = both. */
export type VenueMode = 0 | 1 | 2;
export type Venue = 'oneinch' | 'uniswap';
export const VENUE_LABELS: Record<VenueMode, string> = { 0: '1inch', 1: 'Uniswap', 2: 'Both' };

export interface PoolKey {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
}

export interface VenueInfo {
  mode: VenueMode;
  /** Venues the engine currently accepts, 1inch first. */
  venues: Venue[];
  hook: Address | null;
  poolKey: PoolKey | null;
}

export function venuesFor(mode: VenueMode): Venue[] {
  return mode === 0 ? ['oneinch'] : mode === 1 ? ['uniswap'] : ['oneinch', 'uniswap'];
}

/** Reads the engine's venue switch. Engines on the pre-venue implementation read as 1inch only. */
export async function readVenue(client: PublicClient, engine: Address): Promise<VenueInfo> {
  const [mode, hook] = await Promise.all([
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'venueMode' }).catch(() => 0),
    client.readContract({ address: engine, abi: lopmmEngineAbi, functionName: 'uniswapHook' }).catch(() => zeroAddress),
  ]);
  const numeric = Number(mode);
  const venueMode: VenueMode = numeric === 1 || numeric === 2 ? numeric : 0;
  let poolKey: PoolKey | null = null;
  if (hook !== zeroAddress) {
    const key = await client.readContract({ address: hook, abi: vertigoUniswapHookAbi, functionName: 'poolKeyOf', args: [engine] });
    if (key.hooks !== zeroAddress) {
      poolKey = { currency0: key.currency0, currency1: key.currency1, fee: Number(key.fee), tickSpacing: Number(key.tickSpacing), hooks: key.hooks };
    }
  }
  return { mode: venueMode, venues: venuesFor(venueMode), hook: hook === zeroAddress ? null : hook, poolKey };
}

/** Owner transaction for the admin switch. */
export function buildSetVenueTransaction(engine: Address, mode: VenueMode, hook: Address | null): TransactionRequest {
  return {
    to: engine,
    data: encodeFunctionData({ abi: lopmmEngineAbi, functionName: 'setVenue', args: [mode, hook ?? zeroAddress] }),
    value: 0n,
  };
}

const permit2Abi = parseAbi([
  'function approve(address token, address spender, uint160 amount, uint48 expiration)',
  'function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)',
]);
const universalRouterAbi = parseAbi(['function execute(bytes commands, bytes[] inputs, uint256 deadline) payable']);

/** Universal Router command and V4Router action codes (v4-periphery Commands / Actions). */
export const V4_SWAP = 0x10;
export const ACTION_SWAP_EXACT_IN_SINGLE = 0x06;
export const ACTION_SETTLE = 0x0b;

const poolKeyComponents = [
  { name: 'currency0', type: 'address' },
  { name: 'currency1', type: 'address' },
  { name: 'fee', type: 'uint24' },
  { name: 'tickSpacing', type: 'int24' },
  { name: 'hooks', type: 'address' },
] as const;

/**
 * The V4_SWAP input: pay first (SETTLE from the user through Permit2), then an exact-input swap
 * of exactly that amount. The hook moves the settled collateral into the engine, so settling
 * before the swap is required.
 */
export function encodeV4SwapInput(poolKey: PoolKey, collateral: Address, amountIn: bigint, hookData: Hex): Hex {
  if (amountIn <= 0n || amountIn >= 2n ** 127n) throw new Error('Invalid amount');
  const c = collateral.toLowerCase();
  if (poolKey.currency0.toLowerCase() !== c && poolKey.currency1.toLowerCase() !== c) {
    throw new Error('Pool does not trade this collateral');
  }
  const zeroForOne = poolKey.currency0.toLowerCase() === c;
  const actions = encodePacked(['uint8', 'uint8'], [ACTION_SETTLE, ACTION_SWAP_EXACT_IN_SINGLE]);
  const settle = encodeAbiParameters(
    [{ type: 'address' }, { type: 'uint256' }, { type: 'bool' }],
    [collateral, amountIn, true],
  );
  const swap = encodeAbiParameters(
    [
      {
        type: 'tuple',
        components: [
          { name: 'poolKey', type: 'tuple', components: poolKeyComponents },
          { name: 'zeroForOne', type: 'bool' },
          { name: 'amountIn', type: 'uint128' },
          { name: 'amountOutMinimum', type: 'uint128' },
          { name: 'hookData', type: 'bytes' },
        ],
      },
    ],
    [{ poolKey, zeroForOne, amountIn, amountOutMinimum: 0n, hookData }],
  );
  return encodeAbiParameters([{ type: 'bytes' }, { type: 'bytes[]' }], [actions, [settle, swap]]);
}

export interface UniswapTrade {
  /** ERC-20 approval of the exact payment to Permit2, then Permit2 approval to the router. */
  approvals: { token: TransactionRequest; permit2: TransactionRequest };
  trade: TransactionRequest;
}

/**
 * Wallet transactions for an amount quote on the Uniswap v4 venue. The swap is exact-input for
 * exactly the quoted fee-inclusive payment; the engine reverts if the price moved
 * (stateVersion) or the amount differs.
 */
export function buildUniswapTrade(
  result: Extract<AmountQuoteResult, { ok: true }>,
  authorization: CapacityAuthorization,
  venue: { poolKey: PoolKey; universalRouter?: Address; permit2?: Address },
): UniswapTrade {
  const router = venue.universalRouter ?? UNISWAP_SEPOLIA.universalRouter;
  const permit2 = venue.permit2 ?? UNISWAP_SEPOLIA.permit2;
  const amount = result.totalPaymentUsdc;
  const collateral = result.snapshot.collateral;
  const hookData = encodeTradeArgs({
    mask: result.selection.mask,
    side: result.selection.side,
    stateVersion: result.stateVersion,
    requestedWad: result.requestedWad,
    auth: encodeCapacityAuth(authorization),
  });
  const input = encodeV4SwapInput(venue.poolKey, collateral, amount, hookData);
  return {
    approvals: {
      token: {
        to: collateral,
        data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [permit2, amount] }),
        value: 0n,
      },
      permit2: {
        to: permit2,
        data: encodeFunctionData({
          abi: permit2Abi,
          functionName: 'approve',
          args: [collateral, router, amount, Number(result.deadline)],
        }),
        value: 0n,
      },
    },
    trade: {
      to: router,
      data: encodeFunctionData({
        abi: universalRouterAbi,
        functionName: 'execute',
        args: [encodePacked(['uint8'], [V4_SWAP]), [input], result.deadline],
      }),
      value: 0n,
    },
  };
}

/** Current allowances for the Uniswap path, so the app only asks for approvals it needs. */
export async function readUniswapAllowances(
  client: PublicClient,
  owner: Address,
  collateral: Address,
  universalRouter: Address = UNISWAP_SEPOLIA.universalRouter,
  permit2: Address = UNISWAP_SEPOLIA.permit2,
): Promise<{ token: bigint; permit2: bigint; permit2Expiration: number }> {
  const [token, [amount, expiration]] = await Promise.all([
    client.readContract({ address: collateral, abi: erc20Abi, functionName: 'allowance', args: [owner, permit2] }),
    client.readContract({ address: permit2, abi: permit2Abi, functionName: 'allowance', args: [owner, collateral, universalRouter] }),
  ]);
  return { token, permit2: amount, permit2Expiration: Number(expiration) };
}
