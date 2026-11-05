import { Address as SdkAddress, HexString, Order, SwapVMContract, TakerTraits } from '@1inch/swap-vm-sdk';
import type { Address, Hex } from 'viem';

export interface AquaSwapRequest {
  router: Address;
  encodedOrder: Hex;
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
  minimumAmountOut: bigint;
  deadline: bigint;
}

/** Standard v1.0.2 token-pair plumbing only; not a LOPMM trade authorization API. */
export function buildAquaSwapTransaction(request: AquaSwapRequest) {
  if (request.amountIn <= 0n || request.minimumAmountOut <= 0n) throw new Error('Positive input and minimum output required');
  if (request.tokenIn.toLowerCase() === request.tokenOut.toLowerCase()) throw new Error('Distinct tokens required');
  if (request.deadline <= 0n || request.deadline >= 2n ** 40n) throw new Error('Nonzero uint40 deadline required');
  const order = Order.decode(new HexString(request.encodedOrder));
  if (!order.traits.useAquaInsteadOfSignature) throw new Error('Aqua-mode order required');
  const call = new SwapVMContract(new SdkAddress(request.router)).swap({
    order,
    tokenIn: new SdkAddress(request.tokenIn),
    tokenOut: new SdkAddress(request.tokenOut),
    amount: request.amountIn,
    takerTraits: TakerTraits.new({
      exactIn: true,
      firstTransferFromTaker: true,
      useTransferFromAndAquaPush: true,
      threshold: request.minimumAmountOut,
      deadline: request.deadline,
    }),
  });
  return { to: call.to.toString() as Address, data: call.data.toString() as Hex, value: call.value };
}
