// SPDX-License-Identifier: LicenseRef-Degensoft-Aqua-Source-1.1
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {Aqua} from "aqua/src/Aqua.sol";
import {IAqua} from "aqua/src/interfaces/IAqua.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {VertigoTestCollateral} from "../../src/spike/VertigoTestCollateral.sol";
import {AquaSmokeVault} from "../../src/spike/AquaSmokeVault.sol";
import {AquaSmokeApp} from "../../src/spike/AquaSmokeApp.sol";

abstract contract AquaSmokeFixture is Test {
    IAqua internal aqua;
    VertigoTestCollateral internal token;
    AquaSmokeApp internal app;
    AquaSmokeVault internal vault;
    address internal alice;
    uint256 internal constant PREMIUM = 1e6;
    uint256 internal constant PAYOUT = 2e6;

    function deploySmoke(IAqua registry, uint256 funding) internal {
        aqua = registry;
        alice = makeAddr("alice");
        token = new VertigoTestCollateral();
        app = new AquaSmokeApp(registry, token, address(this), PREMIUM, PAYOUT);
        vault = new AquaSmokeVault(registry, token, address(app), address(this));
        token.mint(address(vault), funding);
        vault.activate();
        app.initialize(vault);
        token.mint(alice, 10e6);
        vm.prank(alice);
        token.approve(address(app), type(uint256).max);
    }

    function buy() internal returns (uint256 id) {
        vm.prank(alice);
        return app.buy();
    }

    function assertBalance(uint256 expected) internal view {
        (uint248 virtualBalance, uint8 count) =
            aqua.rawBalances(address(vault), address(app), app.strategyHash(), address(token));
        assertEq(virtualBalance, expected);
        assertEq(count, 1);
        assertEq(token.balanceOf(address(vault)), expected);
        assertEq(token.balanceOf(address(aqua)), 0);
        assertEq(token.balanceOf(address(app)), 0);
    }
}

contract AquaSmokeTest is AquaSmokeFixture {
    function setUp() public {
        deploySmoke(IAqua(address(new Aqua())), 100e6);
    }

    function testPremiumAndDelayedPayoutReconcileRealAndVirtualBalances() public {
        assertEq(token.decimals(), 6);
        assertBalance(100e6);
        uint256 id = buy();
        assertBalance(101e6);
        assertEq(token.balanceOf(alice), 9e6);
        assertEq(app.reserved(), PAYOUT);
        vm.warp(block.timestamp + 3 days);
        app.resolve(true);
        vm.prank(alice);
        assertEq(app.claim(id), PAYOUT);
        assertBalance(99e6);
        assertEq(token.balanceOf(alice), 11e6);
        assertEq(app.reserved(), 0);
    }

    function testClaimRejectsWrongOwnerAndUnresolvedThenCannotPayTwice() public {
        uint256 id = buy();
        vm.expectRevert(AquaSmokeApp.Unauthorized.selector);
        app.claim(id);
        vm.prank(alice);
        vm.expectRevert(AquaSmokeApp.Unresolved.selector);
        app.claim(id);
        app.resolve(true);
        vm.prank(alice);
        app.claim(id);
        vm.prank(alice);
        vm.expectRevert(AquaSmokeApp.AlreadyClaimed.selector);
        app.claim(id);
    }

    function testInsufficientReserveRollsBackPremiumAndPosition() public {
        deploySmoke(aqua, 500_000);
        vm.prank(alice);
        vm.expectRevert(AquaSmokeApp.InsufficientReserve.selector);
        app.buy();
        assertBalance(500_000);
        assertEq(token.balanceOf(alice), 10e6);
        assertEq(app.nextPositionId(), 0);
        assertEq(app.reserved(), 0);
    }

    function testRevertingPremiumTransferDoesNotCreatePosition() public {
        vm.prank(alice);
        token.approve(address(app), 0);
        vm.prank(alice);
        vm.expectRevert();
        app.buy();
        assertBalance(100e6);
        assertEq(app.nextPositionId(), 0);
        assertEq(app.reserved(), 0);
    }

    function testRevertingPayoutPreservesClaimAndReserveForRetry() public {
        uint256 id = buy();
        app.resolve(true);
        vm.mockCall(
            address(token),
            abi.encodeCall(IERC20.transferFrom, (address(vault), alice, PAYOUT)),
            abi.encode(false)
        );
        vm.prank(alice);
        vm.expectRevert();
        app.claim(id);
        (, bool claimed) = app.positions(id);
        assertFalse(claimed);
        assertEq(app.reserved(), PAYOUT);
        assertBalance(101e6);
        vm.clearMockedCalls();
        vm.prank(alice);
        app.claim(id);
        assertBalance(99e6);
    }

    function testLosingClaimReleasesReserveWithoutTransfer() public {
        uint256 id = buy();
        app.resolve(false);
        vm.prank(alice);
        assertEq(app.claim(id), 0);
        assertBalance(101e6);
        assertEq(app.reserved(), 0);
    }

    function testOnlyOperatorCanResolveAndRoundCannotReopen() public {
        buy();
        vm.prank(alice);
        vm.expectRevert(AquaSmokeApp.Unauthorized.selector);
        app.resolve(true);
        app.resolve(true);
        vm.expectRevert(AquaSmokeApp.RoundClosed.selector);
        app.resolve(false);
        vm.prank(alice);
        vm.expectRevert(AquaSmokeApp.RoundClosed.selector);
        app.buy();
    }

    function testVaultAndAppInitializeOnlyOnce() public {
        vm.expectRevert(AquaSmokeVault.AlreadyActivated.selector);
        vault.activate();
        vm.expectRevert(AquaSmokeApp.AlreadyInitialized.selector);
        app.initialize(vault);
        vm.prank(alice);
        vm.expectRevert(AquaSmokeVault.Unauthorized.selector);
        vault.activate();
    }

    function testDifferentCallerCannotPullAppsAllocation() public {
        bytes32 hash = app.strategyHash();
        vm.prank(alice);
        vm.expectRevert();
        aqua.pull(address(vault), hash, address(token), 1, alice);
        assertBalance(100e6);
    }

    function testTwoVaultsCannotSpendEachOthersFunds() public {
        AquaSmokeApp first = app;
        AquaSmokeVault firstVault = vault;
        VertigoTestCollateral firstToken = token;
        uint256 firstId = buy();
        deploySmoke(aqua, 20e6);
        buy();
        app.resolve(true);
        vm.prank(alice);
        app.claim(1);
        assertBalance(19e6);
        assertEq(firstToken.balanceOf(address(firstVault)), 101e6);
        assertEq(first.reserved(), PAYOUT);
        first.resolve(true);
        vm.prank(alice);
        first.claim(firstId);
        assertEq(firstToken.balanceOf(address(firstVault)), 99e6);
    }
}

contract AquaSepoliaForkTest is AquaSmokeFixture {
    /// @dev Explicitly skipped without SEPOLIA_RPC. Fork evidence is not a public broadcast.
    function testOfficialRegistryPremiumAndClaim() public {
        string memory rpc = vm.envOr("SEPOLIA_RPC", string(""));
        if (bytes(rpc).length == 0) vm.skip(true);
        vm.createSelectFork(rpc, 12_070_394);
        address registry = 0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a;
        assertEq(
            registry.codehash, 0x720bc02d220db318164dc3bade86eec1f3655bdc00fc1174de7d816a95c341f8
        );
        deploySmoke(IAqua(registry), 100e6);
        uint256 id = buy();
        app.resolve(true);
        vm.prank(alice);
        app.claim(id);
        assertBalance(99e6);
    }
}
