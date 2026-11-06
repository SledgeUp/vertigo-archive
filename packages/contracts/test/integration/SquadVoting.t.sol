// SPDX-License-Identifier: LicenseRef-Degensoft-SwapVM-1.1
pragma solidity 0.8.30;

import {Aqua} from "aqua/src/Aqua.sol";
import {IAqua} from "aqua/src/interfaces/IAqua.sol";
import {AquaSwapVMRouter} from "swap-vm/src/routers/AquaSwapVMRouter.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {LopmmPricing as Pricing} from "../../src/lopmm/LopmmPricing.sol";
import {LopmmEngine} from "../../src/engine/LopmmEngine.sol";
import {VertigoRegistry} from "../../src/registry/VertigoRegistry.sol";
import {
    SquadVoteResolver,
    IVoteRegistry,
    IVoteGate
} from "../../src/settlement/SquadVoteResolver.sol";
import {EngineFixture} from "./LopmmEngine.t.sol";

/// @dev Squad engine using the vote resolver, three gate-verified members and one unverified.
abstract contract SquadVotingFixture is EngineFixture {
    VertigoRegistry internal registry;
    SquadVoteResolver internal voter;
    LopmmEngine internal publicEngine;
    LopmmEngine internal squad;
    address internal carol = makeAddr("carol");
    address internal dave = makeAddr("dave");
    address internal eve = makeAddr("eve");
    address internal frank = makeAddr("frank");

    function setUp() public virtual {
        IAqua local = IAqua(address(new Aqua()));
        deploy(
            local,
            new AquaSwapVMRouter(
                address(local), address(0xBEEF), address(this), "Vertigo SwapVM", "1.0.2"
            )
        );
        publicEngine = engine;
        registry = VertigoRegistry(
            address(
                new ERC1967Proxy(
                    address(new VertigoRegistry()),
                    abi.encodeCall(VertigoRegistry.initialize, (operator))
                )
            )
        );
        voter = SquadVoteResolver(
            address(
                new ERC1967Proxy(
                    address(new SquadVoteResolver()),
                    abi.encodeCall(
                        SquadVoteResolver.initialize,
                        (operator, IVoteRegistry(address(registry)), IVoteGate(address(gate)))
                    )
                )
            )
        );
        // Verify humans the live way: one voucher-backed trade binds wallet -> human at the gate.
        usdc.mint(dave, 100e6);
        usdc.mint(frank, 100e6);
        vm.prank(dave);
        usdc.approve(address(router), type(uint256).max);
        vm.prank(frank);
        usdc.approve(address(router), type(uint256).max);
        buy(alice, 1, 1, 52e16);
        buy(bob, 2, 1, 52e16);
        buy(dave, 4, 1, 52e16);

        usdc.mint(carol, 500e6);
        vm.startPrank(carol);
        usdc.approve(address(factory), 500e6);
        (address created,) = factory.createSquad(createParams("Squad A", address(voter), 500e6));
        address[] memory accounts = new address[](4);
        accounts[0] = alice;
        accounts[1] = bob;
        accounts[2] = dave;
        accounts[3] = eve; // member but never verified at the gate
        registry.addMembers(created, accounts);
        vm.stopPrank();
        squad = LopmmEngine(created);
    }

    function use(LopmmEngine target) internal {
        engine = target;
        positions = target.positions();
        order = target.order();
    }

    function open() internal {
        vm.prank(carol);
        voter.openVote(address(squad), 0, carol);
    }
}

/// @dev Subjective squad resolution with a gate-verified, frozen electorate.
contract SquadVotingTest is SquadVotingFixture {
    function testOpenFreezesVerifiedElectorateOnly() public {
        open();
        address[] memory list = voter.electorate(address(squad), 0);
        assertEq(list.length, 3);
        assertTrue(voter.isElector(voter.keyOf(address(squad), 0), alice));
        assertFalse(voter.isElector(voter.keyOf(address(squad), 0), eve));
        assertEq(voter.voteOf(address(squad), 0).electorateSize, 3);

        // Late joiners (even verified) never enter a frozen electorate.
        use(publicEngine);
        buy(frank, 1, 1, 6e17);
        address[] memory late = new address[](1);
        late[0] = frank;
        vm.prank(carol);
        registry.addMembers(address(squad), late);
        assertFalse(voter.isElector(voter.keyOf(address(squad), 0), frank));
    }

    function testOpenGuards() public {
        vm.prank(dave);
        vm.expectRevert(SquadVoteResolver.Unauthorized.selector);
        voter.openVote(address(squad), 0, carol);
        // Public engine events use the operator as resolver, not this contract.
        vm.prank(operator);
        vm.expectRevert(SquadVoteResolver.InvalidEvent.selector);
        voter.openVote(address(publicEngine), 0, operator);
        open();
        vm.prank(carol);
        vm.expectRevert(
            abi.encodeWithSelector(
                SquadVoteResolver.InvalidPhase.selector, SquadVoteResolver.Phase.Open
            )
        );
        voter.openVote(address(squad), 0, carol);
        vm.warp(closesAt);
        vm.prank(carol);
        vm.expectRevert(SquadVoteResolver.InvalidEvent.selector);
        voter.openVote(address(squad), 1, carol);
    }

    function testTooFewVerifiedMembersCannotOpen() public {
        vm.prank(carol);
        registry.removeMember(address(squad), dave);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(SquadVoteResolver.TooFewVerified.selector, 2));
        voter.openVote(address(squad), 0, carol);
    }

    function testUnchallengedProposalFinalizesAndClaimsPay() public {
        use(squad);
        (uint256 id, Pricing.Preview memory p) = buy(alice, 1, 1, 6e17);
        open();
        vm.prank(carol);
        vm.expectRevert(SquadVoteResolver.OutsideWindow.selector);
        voter.propose(address(squad), 0, 1, "too early");
        vm.warp(closesAt);
        vm.prank(alice);
        vm.expectRevert(SquadVoteResolver.Unauthorized.selector);
        voter.propose(address(squad), 0, 1, "not the proposer");
        vm.prank(carol);
        vm.expectRevert(SquadVoteResolver.InvalidOutcome.selector);
        voter.propose(address(squad), 0, 2, "void is not proposable");
        vm.prank(carol);
        voter.propose(address(squad), 0, 1, "ipfs://pitch-video");
        vm.expectRevert(SquadVoteResolver.NotFinalizable.selector);
        voter.finalize(address(squad), 0);
        vm.warp(block.timestamp + voter.CHALLENGE_WINDOW() + 1);
        (bool ready, uint8 expected) = voter.finalizable(address(squad), 0);
        assertTrue(ready);
        assertEq(expected, 1);
        vm.prank(eve); // anyone may finalize
        assertEq(voter.finalize(address(squad), 0), 1);
        (LopmmEngine.EventInfo memory info,) = squad.eventInfo(0);
        assertTrue(info.resolved);
        assertEq(info.outcome, 1);
        assertEq(voter.voteOf(address(squad), 0).evidence, "ipfs://pitch-video");
        vm.prank(alice);
        assertEq(squad.claim(id), p.payoutsUsdc[1]);
        // Final: no second settlement through the voter or the engine owner.
        vm.expectRevert(
            abi.encodeWithSelector(
                SquadVoteResolver.InvalidPhase.selector, SquadVoteResolver.Phase.Finalized
            )
        );
        voter.finalize(address(squad), 0);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.InvalidEvent.selector, 0));
        squad.closeAndResolve(0, 0);
    }

    function testMissingProposalFinalizesVoid() public {
        use(squad);
        (uint256 id, Pricing.Preview memory p) = buy(alice, 1, 1, 6e17);
        open();
        vm.warp(closesAt + voter.PROPOSAL_WINDOW());
        vm.expectRevert(SquadVoteResolver.NotFinalizable.selector);
        voter.finalize(address(squad), 0);
        vm.warp(block.timestamp + 1);
        vm.prank(carol);
        vm.expectRevert(SquadVoteResolver.OutsideWindow.selector);
        voter.propose(address(squad), 0, 1, "late");
        assertEq(voter.finalize(address(squad), 0), 2);
        vm.prank(alice);
        assertEq(squad.claim(id), (p.payoutsWad[0] + p.payoutsWad[1]) / 2e12);
    }

    function testChallengeAndStrictMajorityFinalizesEarly() public {
        open();
        vm.warp(closesAt);
        vm.prank(carol);
        voter.propose(address(squad), 0, 1, "says yes");
        vm.prank(eve);
        vm.expectRevert(SquadVoteResolver.NotEligible.selector);
        voter.challenge(address(squad), 0, "not an elector");
        vm.prank(bob);
        voter.challenge(address(squad), 0, "pitch ran over");
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(
                SquadVoteResolver.InvalidPhase.selector, SquadVoteResolver.Phase.Challenged
            )
        );
        voter.challenge(address(squad), 0, "second challenge");
        vm.prank(alice);
        voter.vote(address(squad), 0, 0);
        vm.prank(alice);
        vm.expectRevert(SquadVoteResolver.AlreadyVoted.selector);
        voter.vote(address(squad), 0, 1);
        vm.expectRevert(SquadVoteResolver.NotFinalizable.selector);
        voter.finalize(address(squad), 0);
        vm.prank(bob);
        voter.vote(address(squad), 0, 0);
        // 2 of 3 is strictly more than half of the electorate: settle before the deadline.
        assertEq(voter.finalize(address(squad), 0), 0);
        vm.prank(dave);
        vm.expectRevert(
            abi.encodeWithSelector(
                SquadVoteResolver.InvalidPhase.selector, SquadVoteResolver.Phase.Finalized
            )
        );
        voter.vote(address(squad), 0, 1);
        (LopmmEngine.EventInfo memory info,) = squad.eventInfo(0);
        assertEq(info.outcome, 0);
    }

    function testSplitVoteFinalizesVoidAtDeadline() public {
        open();
        vm.warp(closesAt);
        vm.prank(carol);
        voter.propose(address(squad), 0, 1, "says yes");
        vm.prank(dave);
        voter.challenge(address(squad), 0, "disputed");
        vm.prank(alice);
        voter.vote(address(squad), 0, 1);
        vm.prank(bob);
        voter.vote(address(squad), 0, 0);
        vm.prank(dave);
        voter.vote(address(squad), 0, 2);
        vm.expectRevert(SquadVoteResolver.NotFinalizable.selector);
        voter.finalize(address(squad), 0);
        vm.warp(block.timestamp + voter.VOTE_WINDOW() + 1);
        assertEq(voter.finalize(address(squad), 0), 2);
        SquadVoteResolver.Vote memory record = voter.voteOf(address(squad), 0);
        assertEq(record.tally[0] + record.tally[1] + record.tally[2], 3);
        assertEq(record.challenger, dave);
    }

    function testChallengeAndVoteWindowsAreEnforced() public {
        open();
        vm.warp(closesAt);
        vm.prank(carol);
        voter.propose(address(squad), 0, 1, "says yes");
        vm.warp(block.timestamp + voter.CHALLENGE_WINDOW() + 1);
        vm.prank(bob);
        vm.expectRevert(SquadVoteResolver.OutsideWindow.selector);
        voter.challenge(address(squad), 0, "too late");
    }

    function testVoterIsTheOnlyResolverAndUpgradeIsOwnerOnly() public {
        open();
        vm.warp(closesAt);
        vm.prank(carol);
        vm.expectRevert(LopmmEngine.Unauthorized.selector);
        squad.resolve(0, 1);
        address v2 = address(new SquadVoteResolver());
        vm.prank(carol);
        vm.expectRevert(SquadVoteResolver.Unauthorized.selector);
        voter.upgradeToAndCall(v2, "");
        vm.prank(operator);
        voter.upgradeToAndCall(v2, "");
        assertEq(voter.voteOf(address(squad), 0).electorateSize, 3);
    }
}
