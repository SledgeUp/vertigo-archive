// SPDX-License-Identifier: LicenseRef-Degensoft-SwapVM-1.1
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {Aqua} from "aqua/src/Aqua.sol";
import {IAqua} from "aqua/src/interfaces/IAqua.sol";
import {ISwapVM} from "swap-vm/src/interfaces/ISwapVM.sol";
import {AquaSwapVMRouter} from "swap-vm/src/routers/AquaSwapVMRouter.sol";
import {MakerTraitsLib} from "swap-vm/src/libs/MakerTraits.sol";
import {TakerTraitsLib} from "swap-vm/src/libs/TakerTraits.sol";
import {VertigoTestCollateral} from "../../src/spike/VertigoTestCollateral.sol";

/// @dev Real v1.0.2 plumbing, not LOPMM pricing or a prediction position.
contract SwapVMCompatibilityTest is Test {
    using stdJson for string;
    IAqua internal aqua;
    AquaSwapVMRouter internal router;
    VertigoTestCollateral internal tokenIn;
    VertigoTestCollateral internal tokenOut;
    address internal maker;
    address internal alice;
    ISwapVM.Order internal order;
    uint256 internal constant RESERVE = 100e6;

    function setUp() public {
        aqua = IAqua(address(new Aqua()));
        router = new AquaSwapVMRouter(
            address(aqua), address(0xBEEF), address(this), "Vertigo SwapVM Spike", "1.0.2"
        );
        tokenIn = new VertigoTestCollateral();
        tokenOut = new VertigoTestCollateral();
        maker = makeAddr("maker");
        alice = makeAddr("alice");
        order = makeOrder(maker, hex"1100");
        tokenIn.mint(maker, RESERVE);
        tokenOut.mint(maker, RESERVE);
        tokenIn.mint(alice, 10e6);
        vm.startPrank(maker);
        tokenIn.approve(address(aqua), type(uint256).max);
        tokenOut.approve(address(aqua), type(uint256).max);
        address[] memory tokens = new address[](2);
        tokens[0] = address(tokenIn);
        tokens[1] = address(tokenOut);
        uint256[] memory amounts = new uint256[](2);
        amounts[0] = RESERVE;
        amounts[1] = RESERVE;
        aqua.ship(address(router), abi.encode(order), tokens, amounts);
        vm.stopPrank();
        vm.prank(alice);
        tokenIn.approve(address(router), type(uint256).max);
    }

    function makeOrder(address maker_, bytes memory program)
        internal
        pure
        returns (ISwapVM.Order memory)
    {
        MakerTraitsLib.Args memory args;
        args.maker = maker_;
        args.useAquaInsteadOfSignature = true;
        args.program = program;
        return MakerTraitsLib.build(args);
    }

    function traits(address taker, uint256 minimum, uint40 deadline)
        internal
        pure
        returns (bytes memory)
    {
        TakerTraitsLib.Args memory args;
        args.taker = taker;
        args.isExactIn = true;
        args.isFirstTransferFromTaker = true;
        args.useTransferFromAndAquaPush = true;
        args.threshold = abi.encode(minimum);
        args.deadline = deadline;
        return TakerTraitsLib.build(args);
    }

    function testPublishedSDKMatchesPinnedSolidityOrderTraitsAndSelectors() public view {
        string memory fixture = vm.readFile("test/fixtures/sdk-v1.0.2.json");
        address fixtureMaker = fixture.readAddress(".maker");
        ISwapVM.Order memory fixtureOrder = makeOrder(fixtureMaker, hex"1100");
        bytes memory data = traits(address(this), 900_000, 2_000_000_000);
        assertEq(abi.encode(fixtureOrder), fixture.readBytes(".encodedOrder"));
        assertEq(keccak256(abi.encode(fixtureOrder)), fixture.readBytes32(".orderHash"));
        assertEq(router.hash(fixtureOrder), fixture.readBytes32(".strategyHash"));
        assertEq(data, fixture.readBytes(".takerData"));
        assertEq(
            abi.encodeCall(
                ISwapVM.swap,
                (
                    fixtureOrder,
                    fixture.readAddress(".tokenIn"),
                    fixture.readAddress(".tokenOut"),
                    1e6,
                    data
                )
            ),
            fixture.readBytes(".swapCalldata")
        );
        assertEq(
            abi.encodeCall(
                ISwapVM.quote,
                (
                    fixtureOrder,
                    fixture.readAddress(".tokenIn"),
                    fixture.readAddress(".tokenOut"),
                    1e6,
                    data
                )
            ),
            fixture.readBytes(".quoteCalldata")
        );
    }

    function testQuoteIsStaticAndSwapMovesRealTokensAndVirtualBalances() public {
        uint256 expected = 1e6 * RESERVE / (RESERVE + 1e6);
        bytes memory data = traits(alice, expected, uint40(block.timestamp + 300));
        vm.prank(alice);
        (uint256 input, uint256 output, bytes32 hash) =
            ISwapVM(address(router)).quote(order, address(tokenIn), address(tokenOut), 1e6, data);
        assertEq(input, 1e6);
        assertEq(output, expected);
        assertEq(tokenOut.balanceOf(alice), 0);
        assertEq(tokenIn.balanceOf(maker), RESERVE);
        vm.prank(alice);
        (uint256 actualInput, uint256 actualOutput, bytes32 actualHash) =
            router.swap(order, address(tokenIn), address(tokenOut), 1e6, data);
        assertEq(actualInput, input);
        assertEq(actualOutput, output);
        assertEq(actualHash, hash);
        assertEq(tokenOut.balanceOf(alice), output);
        assertEq(tokenIn.balanceOf(alice), 9e6);
        (uint248 rawIn,) = aqua.rawBalances(maker, address(router), hash, address(tokenIn));
        (uint248 rawOut,) = aqua.rawBalances(maker, address(router), hash, address(tokenOut));
        assertEq(rawIn, RESERVE + input);
        assertEq(rawOut, RESERVE - output);
        assertEq(tokenIn.balanceOf(maker), rawIn);
        assertEq(tokenOut.balanceOf(maker), rawOut);
    }

    function testZeroOutputRejectedByRealRouterBeforeAnyPayment() public {
        // A salt/no-op program computes no output. Merely adding a ledger write would not fix this.
        ISwapVM.Order memory emptyOutput = makeOrder(maker, hex"1400");
        address[] memory tokens = new address[](2);
        tokens[0] = address(tokenIn);
        tokens[1] = address(tokenOut);
        uint256[] memory amounts = new uint256[](2);
        amounts[0] = RESERVE;
        amounts[1] = RESERVE;
        vm.prank(maker);
        aqua.ship(address(router), abi.encode(emptyOutput), tokens, amounts);
        bytes memory data = traits(alice, 0, uint40(block.timestamp + 300));
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(
                TakerTraitsLib.TakerTraitsAmountOutMustBeGreaterThanZero.selector, 0
            )
        );
        router.swap(emptyOutput, address(tokenIn), address(tokenOut), 1e6, data);
        assertEq(tokenIn.balanceOf(alice), 10e6);
        assertEq(tokenOut.balanceOf(alice), 0);
    }

    function testBadThresholdAndExpiredDeadlineRevert() public {
        bytes memory strict = traits(alice, RESERVE, uint40(block.timestamp + 300));
        vm.prank(alice);
        vm.expectRevert();
        router.swap(order, address(tokenIn), address(tokenOut), 1e6, strict);
        vm.warp(1000);
        bytes memory expired = traits(alice, 1, 999);
        vm.prank(alice);
        vm.expectRevert(TakerTraitsLib.TakerTraitsDeadlineExpired.selector);
        router.swap(order, address(tokenIn), address(tokenOut), 1e6, expired);
        assertEq(tokenIn.balanceOf(alice), 10e6);
    }

    function testOutputTransferFailureRollsBackFirstInputPayment() public {
        vm.prank(maker);
        tokenOut.approve(address(aqua), 0);
        bytes memory data = traits(alice, 1, uint40(block.timestamp + 300));
        vm.prank(alice);
        vm.expectRevert();
        router.swap(order, address(tokenIn), address(tokenOut), 1e6, data);
        assertEq(tokenIn.balanceOf(alice), 10e6);
        bytes32 hash = router.hash(order);
        (uint248 rawIn,) = aqua.rawBalances(maker, address(router), hash, address(tokenIn));
        assertEq(rawIn, RESERVE);
    }

    function testRouterBindsToSelectedRegistryAndFitsRuntimeSizeLimit() public view {
        assertEq(address(router.AQUA()), address(aqua));
        assertLe(address(router).code.length, 24_576);
    }
}
