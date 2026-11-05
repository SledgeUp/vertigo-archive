// SPDX-License-Identifier: LicenseRef-Degensoft-SwapVM-1.1
pragma solidity 0.8.30;

import {Aqua} from "aqua/src/Aqua.sol";
import {IAqua} from "aqua/src/interfaces/IAqua.sol";
import {AquaSwapVMRouter} from "swap-vm/src/routers/AquaSwapVMRouter.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {LopmmPricing as Pricing} from "../../src/lopmm/LopmmPricing.sol";
import {LopmmEngine} from "../../src/engine/LopmmEngine.sol";
import {VertigoRegistry} from "../../src/registry/VertigoRegistry.sol";
import {EngineFixture} from "./LopmmEngine.t.sol";

/// @dev God-mode controls: early close-and-resolve, signed squad invites, event text, parlays.
contract AdminControlsTest is EngineFixture {
    VertigoRegistry internal registry;
    uint256 internal operatorKey = uint256(keccak256(abi.encodePacked("operator")));
    uint256 internal carolKey = uint256(keccak256(abi.encodePacked("carol")));
    address internal carol = vm.addr(carolKey);
    address internal dave = makeAddr("dave");
    address internal witness = makeAddr("witness");
    LopmmEngine internal publicEngine;
    LopmmEngine internal squad;

    function setUp() public {
        IAqua local = IAqua(address(new Aqua()));
        deploy(
            local,
            new AquaSwapVMRouter(
                address(local), address(0xBEEF), address(this), "Vertigo SwapVM", "1.0.2"
            )
        );
        assertEq(vm.addr(operatorKey), operator);
        publicEngine = engine;
        registry = VertigoRegistry(
            address(
                new ERC1967Proxy(
                    address(new VertigoRegistry()),
                    abi.encodeCall(VertigoRegistry.initialize, (operator))
                )
            )
        );
        usdc.mint(carol, 500e6);
        vm.startPrank(carol);
        usdc.approve(address(factory), 500e6);
        (address created,) = factory.createSquad(createParams("Squad A", witness, 500e6));
        vm.stopPrank();
        squad = LopmmEngine(created);
    }

    function invite(address target, uint256 nonce, uint64 expiresAt, uint32 maxUses)
        internal
        pure
        returns (VertigoRegistry.Invite memory)
    {
        return VertigoRegistry.Invite(target, nonce, expiresAt, maxUses);
    }

    function sign(VertigoRegistry.Invite memory inv, uint256 key)
        internal
        view
        returns (bytes memory)
    {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, registry.inviteDigest(inv));
        return abi.encodePacked(r, s, v);
    }

    // ---------------------------------------------------------------- closeAndResolve

    function testOwnerClosesAndResolvesEarlyThenClaimsPay() public {
        (uint256 id, Pricing.Preview memory p) = buy(alice, 1, 1, 6e17);
        assertLt(block.timestamp, closesAt);
        vm.prank(operator);
        engine.closeAndResolve(0, 1);
        (LopmmEngine.EventInfo memory info, uint8 state) = engine.eventInfo(0);
        assertTrue(info.resolved);
        assertEq(info.outcome, 1);
        assertEq(info.closesAt, block.timestamp);
        assertEq(state, 2);

        (Pricing.Preview memory q, uint64 version, uint256 next) = engine.previewOrder(1, 1, 7e17);
        bytes memory data =
            traits(1, 1, version, 7e17, q.totalPaymentUsdc, uint40(block.timestamp + 60));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.EventNotOpen.selector, 0));
        router.swap(order, address(usdc), address(positions), next, data);

        vm.prank(alice);
        assertEq(engine.claim(id), p.payoutsUsdc[1]);
    }

    function testCloseAndResolveIsOwnerOnlyAndFinal() public {
        vm.prank(resolver);
        vm.expectRevert(LopmmEngine.Unauthorized.selector);
        engine.closeAndResolve(0, 1);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.InvalidEvent.selector, 6));
        engine.closeAndResolve(6, 1);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.InvalidEvent.selector, 0));
        engine.closeAndResolve(0, 3);
        vm.prank(operator);
        engine.closeAndResolve(0, 2);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.InvalidEvent.selector, 0));
        engine.closeAndResolve(0, 1);
        vm.warp(closesAt);
        vm.prank(resolver);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.InvalidEvent.selector, 0));
        engine.resolve(0, 1);
    }

    function testSquadAdminControlsOnlyTheirEngine() public {
        vm.prank(carol);
        squad.closeAndResolve(1, 0);
        vm.prank(carol);
        vm.expectRevert(LopmmEngine.Unauthorized.selector);
        publicEngine.closeAndResolve(1, 0);
    }

    // ---------------------------------------------------------------- invites

    function testJoinWithOwnerOrSquadAdminInvite() public {
        VertigoRegistry.Invite memory byOwner =
            invite(address(squad), 1, uint64(block.timestamp + 1 days), 0);
        bytes memory ownerSig = sign(byOwner, operatorKey);
        vm.prank(alice);
        registry.join(byOwner, ownerSig);
        VertigoRegistry.Invite memory byAdmin =
            invite(address(squad), 2, uint64(block.timestamp + 1 days), 5);
        bytes memory adminSig = sign(byAdmin, carolKey);
        vm.prank(bob);
        registry.join(byAdmin, adminSig);
        assertTrue(registry.isMember(address(squad), alice));
        assertTrue(registry.isMember(address(squad), bob));
        assertEq(registry.memberCount(address(squad)), 2);
        assertEq(registry.inviteUses(address(squad), 2), 1);
        assertFalse(registry.isMember(address(publicEngine), alice));
    }

    function testInviteRejections() public {
        VertigoRegistry.Invite memory inv =
            invite(address(squad), 7, uint64(block.timestamp + 1 hours), 1);
        uint256 strangerKey = uint256(keccak256(abi.encodePacked("stranger")));
        bytes memory bad = sign(inv, strangerKey);
        vm.prank(alice);
        vm.expectRevert(VertigoRegistry.InvalidSignature.selector);
        registry.join(inv, bad);
        // Carol administers only her squad, not the public engine.
        VertigoRegistry.Invite memory foreign =
            invite(address(publicEngine), 7, uint64(block.timestamp + 1 hours), 0);
        bytes memory foreignSig = sign(foreign, carolKey);
        vm.prank(alice);
        vm.expectRevert(VertigoRegistry.InvalidSignature.selector);
        registry.join(foreign, foreignSig);

        bytes memory good = sign(inv, carolKey);
        vm.prank(alice);
        registry.join(inv, good);
        vm.prank(bob);
        vm.expectRevert(VertigoRegistry.InviteExhausted.selector);
        registry.join(inv, good);

        VertigoRegistry.Invite memory open =
            invite(address(squad), 8, uint64(block.timestamp + 1 hours), 0);
        bytes memory openSig = sign(open, carolKey);
        vm.prank(alice);
        vm.expectRevert(VertigoRegistry.AlreadyMember.selector);
        registry.join(open, openSig);
        vm.prank(carol);
        registry.revokeInvite(address(squad), 8);
        vm.prank(bob);
        vm.expectRevert(VertigoRegistry.InviteRevoked.selector);
        registry.join(open, openSig);

        VertigoRegistry.Invite memory old =
            invite(address(squad), 9, uint64(block.timestamp + 1 hours), 0);
        bytes memory oldSig = sign(old, carolKey);
        vm.warp(block.timestamp + 2 hours);
        vm.prank(bob);
        vm.expectRevert(VertigoRegistry.InviteExpired.selector);
        registry.join(old, oldSig);
    }

    function testAdminAddsAndRemovesMembers() public {
        address[] memory accounts = new address[](2);
        accounts[0] = alice;
        accounts[1] = bob;
        vm.prank(dave);
        vm.expectRevert(VertigoRegistry.Unauthorized.selector);
        registry.addMembers(address(squad), accounts);
        vm.prank(carol);
        registry.addMembers(address(squad), accounts);
        assertEq(registry.members(address(squad)).length, 2);
        vm.prank(operator);
        registry.removeMember(address(squad), alice);
        assertFalse(registry.isMember(address(squad), alice));
        assertEq(registry.members(address(squad))[0], bob);
    }

    // ---------------------------------------------------------------- text and parlays

    function testEventTextMustMatchFrozenCriteria() public {
        string memory text = "Will the squad finish its pitch in 3 minutes?";
        vm.prank(carol);
        squad.defineEvent(5, keccak256(bytes(text)), uint64(block.timestamp + 1 days), witness);
        vm.prank(dave);
        vm.expectRevert(VertigoRegistry.CriteriaMismatch.selector);
        registry.setEventText(address(squad), 5, "Something else");
        vm.prank(dave);
        registry.setEventText(address(squad), 5, text);
        assertEq(registry.eventText(address(squad), 5), text);
        vm.expectRevert(VertigoRegistry.CriteriaMismatch.selector);
        registry.setEventText(address(squad), 6, text);
    }

    function testParlayPresetsAreAdminCuratedAndValidated() public {
        vm.prank(dave);
        vm.expectRevert(VertigoRegistry.Unauthorized.selector);
        registry.addParlay(address(squad), 7, 7, "Clean sweep");
        vm.startPrank(carol);
        registry.addParlay(address(squad), 7, 7, "Clean sweep");
        registry.addParlay(address(squad), 3, 2, "Yes then No");
        vm.expectRevert(VertigoRegistry.InvalidParams.selector);
        registry.addParlay(address(squad), 3, 4, "bad side");
        vm.expectRevert(VertigoRegistry.InvalidParams.selector);
        registry.addParlay(address(squad), 15, 0, "four legs");
        registry.removeParlay(address(squad), 0);
        vm.stopPrank();
        VertigoRegistry.Parlay[] memory list = registry.parlaysOf(address(squad));
        assertEq(list.length, 2);
        assertFalse(list[0].active);
        assertEq(list[1].title, "Yes then No");
    }

    function testRegistryUpgradeIsOwnerOnly() public {
        address v2 = address(new VertigoRegistry());
        vm.prank(carol);
        vm.expectRevert(VertigoRegistry.Unauthorized.selector);
        registry.upgradeToAndCall(v2, "");
        vm.prank(operator);
        registry.upgradeToAndCall(v2, "");
    }
}
