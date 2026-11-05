import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Address, AquaProgramBuilder, MakerTraits, Order, SwapVMContract, TakerTraits } from '@1inch/swap-vm-sdk';
import { AquaProtocolContract } from '@1inch/aqua-sdk';
const maker = new Address('0x1000000000000000000000000000000000000001');
const tokenIn = new Address('0x2000000000000000000000000000000000000002');
const tokenOut = new Address('0x3000000000000000000000000000000000000003');
const router = new Address('0x4000000000000000000000000000000000000004');
export const order = Order.new({ maker, traits: MakerTraits.new({ useAquaInsteadOfSignature: true }), program: new AquaProgramBuilder().xycSwapXD().build() });
const takerTraits = TakerTraits.new({ exactIn: true, firstTransferFromTaker: true,
  useTransferFromAndAquaPush: true, threshold: 900000n, deadline: 2000000000n });
const args = { order, tokenIn, tokenOut, amount: 1000000n, takerTraits };
export const fixture = {
  source: '@1inch/aqua-sdk@0.3.0 + @1inch/swap-vm-sdk@0.4.0',
  maker: maker.toString(), tokenIn: tokenIn.toString(), tokenOut: tokenOut.toString(), router: router.toString(),
  amountIn: '1000000', minimumAmountOut: '900000', deadline: '2000000000',
  encodedOrder: order.encode().toString(), orderHash: order.hash().toString(),
  program: order.program.toString(), takerData: takerTraits.encode().toString(),
  quoteCalldata: SwapVMContract.encodeQuoteCallData(args).toString(),
  swapCalldata: SwapVMContract.encodeSwapCallData(args).toString(),
  strategyHash: AquaProtocolContract.calculateStrategyHash(order.encode()).toString(),
};
const path = fileURLToPath(new URL('../../contracts/test/fixtures/sdk-v1.0.2.json', import.meta.url));
if (process.argv.includes('--write')) writeFileSync(path, JSON.stringify(fixture, null, 2) + '\n');
export function verifyFixture() { assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), fixture); }
