// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {CapacityGate} from "../../src/identity/CapacityGate.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";

contract CapacityGateTest is Test {
    CapacityGate internal gate;
    uint256 internal constant SIGNER_KEY = 0x5157;
    address internal owner = makeAddr("owner");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal squadA = makeAddr("squadA");
    address internal squadB = makeAddr("squadB");
    address internal promoC = makeAddr("promoC");
    address internal privateD = makeAddr("privateD");
    bytes32 internal constant HUMAN = keccak256("alice-human");

    function setUp() public {
        vm.warp(1_762_300_000);
        gate = CapacityGate(
            address(
                new ERC1967Proxy(
                    address(new CapacityGate()),
                    abi.encodeCall(CapacityGate.initialize, (owner, vm.addr(SIGNER_KEY), 40e6))
                )
            )
        );
        vm.startPrank(owner);
        gate.registerEngine(squadA, 20e6, true);
        gate.registerEngine(squadB, 20e6, true);
        gate.registerEngine(promoC, 20e6, true);
        gate.registerEngine(privateD, 20e6, false);
        vm.stopPrank();
    }

    function voucher(address engine, address wallet, bytes32 human, uint256 nonce)
        internal
        view
        returns (CapacityGate.CapacityVoucher memory)
    {
        return CapacityGate.CapacityVoucher({
            poolId: gate.poolIdOf(engine),
            humanId: human,
            wallet: wallet,
            tier: 1,
            epoch: gate.currentEpoch(),
            maxSpend: 20e6,
            expiresAt: uint64(block.timestamp + 600),
            nonce: nonce
        });
    }

    function sign(CapacityGate.CapacityVoucher memory v, uint256 key)
        internal
        view
        returns (bytes memory)
    {
        (uint8 sv, bytes32 r, bytes32 s) = vm.sign(key, gate.digest(v));
        return abi.encode(v, abi.encodePacked(r, s, sv));
    }

    function auth(address engine, address wallet, bytes32 human, uint256 nonce)
        internal
        view
        returns (bytes memory)
    {
        return sign(voucher(engine, wallet, human, nonce), SIGNER_KEY);
    }

    function consume(address engine, address wallet, uint256 amount, bytes memory data) internal {
        vm.prank(engine);
        gate.consume(wallet, amount, data);
    }

    function testPoolIdMatchesIssuerLowercaseAddressConvention() public view {
        address engine = 0xabCDeF0123456789AbcdEf0123456789aBCDEF01;
        assertEq(
            gate.poolIdOf(engine), keccak256(bytes("0xabcdef0123456789abcdef0123456789abcdef01"))
        );
    }

    function testConsumeUpdatesBothCountersAndBindsWallet() public {
        consume(squadA, alice, 7e6, auth(squadA, alice, HUMAN, 1));
        uint64 epoch = gate.currentEpoch();
        assertEq(gate.poolSpent(gate.poolIdOf(squadA), HUMAN, epoch), 7e6);
        assertEq(gate.promotionalSpent(HUMAN, epoch), 7e6);
        assertEq(gate.walletOf(HUMAN), alice);
        assertEq(gate.humanOf(alice), HUMAN);
    }

    function testReusedVoucherAccumulatesAndCannotResetCap() public {
        bytes memory data = auth(squadA, alice, HUMAN, 1);
        consume(squadA, alice, 15e6, data);
        consume(squadA, alice, 5e6, data);
        bytes memory fresh = auth(squadA, alice, HUMAN, 2);
        vm.prank(squadA);
        vm.expectRevert(
            abi.encodeWithSelector(CapacityGate.PersonalCapExceeded.selector, 21e6, 20e6)
        );
        gate.consume(alice, 1e6, fresh);
    }

    function testVoucherMaxSpendBelowPoolCapApplies() public {
        CapacityGate.CapacityVoucher memory v = voucher(squadA, alice, HUMAN, 1);
        v.maxSpend = 5e6;
        bytes memory data = sign(v, SIGNER_KEY);
        vm.prank(squadA);
        vm.expectRevert(abi.encodeWithSelector(CapacityGate.PersonalCapExceeded.selector, 6e6, 5e6));
        gate.consume(alice, 6e6, data);
    }

    function testPromotionalCapIsGlobalAcrossEnginesButPrivatePoolsAreSeparate() public {
        consume(squadA, alice, 20e6, auth(squadA, alice, HUMAN, 1));
        consume(squadB, alice, 20e6, auth(squadB, alice, HUMAN, 2));
        consume(privateD, alice, 20e6, auth(privateD, alice, HUMAN, 3));
        bytes memory data = auth(promoC, alice, HUMAN, 4);
        vm.prank(promoC);
        vm.expectRevert(
            abi.encodeWithSelector(CapacityGate.PromotionalCapExceeded.selector, 40e6 + 1, 40e6)
        );
        gate.consume(alice, 1, data);
    }

    function testNewUtcDayStartsFreshCounters() public {
        consume(squadA, alice, 20e6, auth(squadA, alice, HUMAN, 1));
        vm.warp(block.timestamp + 1 days);
        consume(squadA, alice, 20e6, auth(squadA, alice, HUMAN, 2));
        assertEq(gate.poolSpent(gate.poolIdOf(squadA), HUMAN, gate.currentEpoch()), 20e6);
    }

    function testConflictingNonceRejected() public {
        consume(squadA, alice, 1e6, auth(squadA, alice, HUMAN, 9));
        CapacityGate.CapacityVoucher memory v = voucher(squadA, alice, HUMAN, 9);
        v.maxSpend = 19e6;
        bytes memory data = sign(v, SIGNER_KEY);
        vm.prank(squadA);
        vm.expectRevert(abi.encodeWithSelector(CapacityGate.NonceConflict.selector, 9));
        gate.consume(alice, 1e6, data);
    }

    function testOneWalletPerHumanAndOneHumanPerWallet() public {
        consume(squadA, alice, 1e6, auth(squadA, alice, HUMAN, 1));
        bytes memory secondWallet = auth(squadA, bob, HUMAN, 2);
        vm.prank(squadA);
        vm.expectRevert(
            abi.encodeWithSelector(CapacityGate.WalletAlreadyBound.selector, HUMAN, bob)
        );
        gate.consume(bob, 1e6, secondWallet);
        bytes32 other = keccak256("other-human");
        bytes memory secondHuman = auth(squadA, alice, other, 3);
        vm.prank(squadA);
        vm.expectRevert(
            abi.encodeWithSelector(CapacityGate.WalletAlreadyBound.selector, other, alice)
        );
        gate.consume(alice, 1e6, secondHuman);
    }

    function testRejectsBadSignatureWalletPoolExpiryEpochAndTier() public {
        bytes memory wrongKey = sign(voucher(squadA, alice, HUMAN, 1), 0xBAD);
        vm.prank(squadA);
        vm.expectRevert(CapacityGate.InvalidSignature.selector);
        gate.consume(alice, 1, wrongKey);

        bytes memory data = auth(squadA, alice, HUMAN, 1);
        vm.prank(squadA);
        vm.expectRevert(CapacityGate.VoucherMismatch.selector);
        gate.consume(bob, 1, data);
        vm.prank(squadB);
        vm.expectRevert(CapacityGate.VoucherMismatch.selector);
        gate.consume(alice, 1, data);

        CapacityGate.CapacityVoucher memory v = voucher(squadA, alice, HUMAN, 2);
        v.tier = 0;
        bytes memory lowTier = sign(v, SIGNER_KEY);
        vm.prank(squadA);
        vm.expectRevert(abi.encodeWithSelector(CapacityGate.InsufficientTier.selector, 0));
        gate.consume(alice, 1, lowTier);

        vm.warp(block.timestamp + 601);
        vm.prank(squadA);
        vm.expectRevert(CapacityGate.VoucherExpired.selector);
        gate.consume(alice, 1, data);

        v = voucher(squadA, alice, HUMAN, 3);
        v.epoch -= 1;
        bytes memory stale = sign(v, SIGNER_KEY);
        bytes memory expected =
            abi.encodeWithSelector(CapacityGate.WrongEpoch.selector, v.epoch + 1, v.epoch);
        vm.prank(squadA);
        vm.expectRevert(expected);
        gate.consume(alice, 1, stale);
    }

    function testOnlyRegisteredEnginesConsumeAndAdminControls() public {
        bytes memory data = auth(squadA, alice, HUMAN, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CapacityGate.UnregisteredEngine.selector, alice));
        gate.consume(alice, 1, data);

        vm.expectRevert(CapacityGate.Unauthorized.selector);
        gate.registerEngine(alice, 20e6, true);
        vm.prank(owner);
        vm.expectRevert(CapacityGate.InvalidConfiguration.selector);
        gate.registerEngine(squadA, 1e6, false);

        vm.prank(owner);
        gate.setPaused(true);
        vm.prank(squadA);
        vm.expectRevert(CapacityGate.Paused.selector);
        gate.consume(alice, 1, data);
        vm.prank(owner);
        gate.setPaused(false);

        vm.prank(owner);
        gate.rotateSigner(vm.addr(0xBEEF));
        vm.prank(squadA);
        vm.expectRevert(CapacityGate.InvalidSignature.selector);
        gate.consume(alice, 1, data);
    }
}
