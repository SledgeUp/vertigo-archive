// SPDX-License-Identifier: LicenseRef-Degensoft-SwapVM-1.1
pragma solidity 0.8.30;

import {Aqua} from "aqua/src/Aqua.sol";
import {IAqua} from "aqua/src/interfaces/IAqua.sol";
import {IERC721Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {AquaSwapVMRouter} from "swap-vm/src/routers/AquaSwapVMRouter.sol";
import {LopmmPricing as Pricing} from "../../src/lopmm/LopmmPricing.sol";
import {LopmmEngine} from "../../src/engine/LopmmEngine.sol";
import {VertigoPositions} from "../../src/engine/VertigoPositions.sol";
import {CapacityGate} from "../../src/identity/CapacityGate.sol";
import {VertigoFactory} from "../../src/squads/VertigoFactory.sol";
import {EngineFixture} from "./LopmmEngine.t.sol";

/// @dev Squad engines are clones of the public engine's implementation with isolated state/funds.
contract SquadFactoryTest is EngineFixture {
    address internal carol = makeAddr("carol");
    address internal dave = makeAddr("dave");
    address internal witness = makeAddr("witness");
    uint256 internal constant SQUAD_FUNDING = 500e6;
    LopmmEngine internal publicEngine;

    function setUp() public {
        IAqua local = IAqua(address(new Aqua()));
        deploy(
            local,
            new AquaSwapVMRouter(
                address(local), address(0xBEEF), address(this), "Vertigo SwapVM", "1.0.2"
            )
        );
        publicEngine = engine;
        usdc.mint(carol, 2 * SQUAD_FUNDING);
        usdc.mint(dave, 2 * SQUAD_FUNDING);
        vm.prank(carol);
        usdc.approve(address(factory), type(uint256).max);
        vm.prank(dave);
        usdc.approve(address(factory), type(uint256).max);
    }

    function createSquad(address admin, string memory name) internal returns (LopmmEngine) {
        VertigoFactory.CreateParams memory p = createParams(name, witness, SQUAD_FUNDING);
        p.ensNode = keccak256(bytes(name));
        vm.prank(admin);
        (address created,) = factory.createSquad(p);
        return LopmmEngine(created);
    }

    /// @dev Points the fixture's buy()/traits() helpers at another engine.
    function use(LopmmEngine target) internal {
        engine = target;
        positions = target.positions();
        order = target.order();
    }

    function testCreateSquadIsAtomicRegisteredFundedAndTradable() public {
        (address predictedEngine, address predictedPositions) = factory.predictNext(carol);
        uint256 before = gasleft();
        LopmmEngine squad = createSquad(carol, "Squad A");
        emit log_named_uint("createSquad gas", before - gasleft());

        assertEq(address(squad), predictedEngine);
        assertEq(address(squad.positions()), predictedPositions);
        assertTrue(factory.isEngine(address(squad)));
        VertigoFactory.Squad memory record = factory.squadAt(factory.indexOf(address(squad)) - 1);
        assertEq(record.admin, carol);
        assertEq(record.ensNode, keccak256("Squad A"));
        assertFalse(record.promotional);
        assertEq(record.name, "Squad A");

        assertEq(squad.owner(), carol);
        assertEq(squad.positions().engine(), address(squad));
        assertEq(squad.positions().name(), "Squad A");
        assertEq(squad.positions().nextId(), 1);
        assertEq(squad.strategyHash(), router.hash(squad.order()));
        assertEq(usdc.balanceOf(address(squad)), SQUAD_FUNDING);
        (bytes32 poolId, uint128 cap, bool promotional, bool registered) =
            gate.pools(address(squad));
        assertEq(poolId, gate.poolIdOf(address(squad)));
        assertEq(cap, 20e6);
        assertFalse(promotional);
        assertTrue(registered);
        (LopmmEngine.EventInfo memory info,) = squad.eventInfo(2);
        assertEq(info.resolver, witness);

        use(squad);
        before = gasleft();
        (uint256 id,) = buy(alice, 7, 7, 2e17);
        emit log_named_uint("three-leg trade gas on clone (incl. preview)", before - gasleft());
        assertEq(squad.positions().ownerOf(id), alice);
    }

    function testInitializeRunsOnlyOnceAndImplementationsAreLocked() public {
        LopmmEngine squad = createSquad(carol, "Squad A");
        LopmmEngine.InitParams memory p;
        LopmmEngine.EventSpec[] memory none;
        vm.expectRevert(LopmmEngine.AlreadyInitialized.selector);
        squad.initialize(p, none);
        LopmmEngine engineImpl = LopmmEngine(factory.engineImplementation());
        VertigoPositions positionsImpl = VertigoPositions(factory.positionsImplementation());
        vm.expectRevert(LopmmEngine.AlreadyInitialized.selector);
        engineImpl.initialize(p, none);
        VertigoPositions token = squad.positions();
        vm.expectRevert(VertigoPositions.AlreadyInitialized.selector);
        token.initialize(alice, "x", "x");
        vm.expectRevert(VertigoPositions.AlreadyInitialized.selector);
        positionsImpl.initialize(alice, "x", "x");
    }

    function testTwoSquadsAreIsolated() public {
        LopmmEngine a = createSquad(carol, "Squad A");
        LopmmEngine b = createSquad(dave, "Squad B");
        assertTrue(a.strategyHash() != b.strategyHash());
        assertTrue(address(a.positions()) != address(b.positions()));

        uint128[][] memory booksB = b.selectedBooks(7);
        uint256[] memory quoteB = b.quote(7);
        uint256 balanceB = usdc.balanceOf(address(b));

        use(a);
        (uint256 idA, Pricing.Preview memory pa) = buy(alice, 7, 7, 2e17);
        use(publicEngine);
        buy(alice, 1, 1, 6e17);

        assertEq(abi.encode(b.selectedBooks(7)), abi.encode(booksB));
        assertEq(b.quote(7), quoteB);
        assertEq(b.stateVersion(), 0);
        assertEq(b.reservedUsdc(), 0);
        assertEq(usdc.balanceOf(address(b)), balanceB);
        assertEq(a.stateVersion(), 1);
        assertEq(a.reservedUsdc(), pa.maximumPayoutUsdc);
        assertEq(usdc.balanceOf(address(a)), SQUAD_FUNDING + pa.totalPaymentUsdc);

        // A's position ID does not exist on B, and B's same-numbered position is not alice's.
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, idA));
        b.claim(idA);
        use(b);
        (uint256 idB,) = buy(bob, 1, 1, 6e17);
        assertEq(idB, idA);
        vm.warp(closesAt);
        vm.prank(witness);
        b.resolve(0, 1);
        vm.prank(alice);
        vm.expectRevert(LopmmEngine.Unauthorized.selector);
        b.claim(idB);

        // Admin powers are per engine; withdrawing A's excess leaves B untouched.
        uint256 excessA = usdc.balanceOf(address(a)) - a.reservedUsdc();
        vm.prank(dave);
        vm.expectRevert(LopmmEngine.Unauthorized.selector);
        a.withdrawExcess(dave, 1);
        uint256 balanceBNow = usdc.balanceOf(address(b));
        vm.prank(carol);
        a.withdrawExcess(carol, excessA);
        assertEq(usdc.balanceOf(address(b)), balanceBNow);
        assertEq(usdc.balanceOf(address(a)), a.reservedUsdc());
    }

    function testSquadSpendUsesItsOwnPoolNotPromotionalAllowance() public {
        LopmmEngine squad = createSquad(carol, "Squad A");
        use(squad);
        (, Pricing.Preview memory p) = buy(alice, 1, 1, 6e17);
        bytes32 human = keccak256(abi.encode("human", alice));
        uint64 epoch = gate.currentEpoch();
        assertEq(gate.poolSpent(gate.poolIdOf(address(squad)), human, epoch), p.totalPaymentUsdc);
        assertEq(gate.promotionalSpent(human, epoch), 0);
        assertEq(gate.poolSpent(gate.poolIdOf(address(publicEngine)), human, epoch), 0);
    }

    function testOnlyEachEventsResolverCanResolve() public {
        LopmmEngine squad = createSquad(carol, "Squad A");
        vm.warp(closesAt);
        vm.prank(resolver);
        vm.expectRevert(LopmmEngine.Unauthorized.selector);
        squad.resolve(0, 1);
        vm.prank(carol);
        vm.expectRevert(LopmmEngine.Unauthorized.selector);
        squad.resolve(0, 1);
        vm.prank(witness);
        squad.resolve(0, 1);
        vm.prank(witness);
        vm.expectRevert(LopmmEngine.Unauthorized.selector);
        squad.resolve(5, 1);
    }

    function testAdminDefinesLaterEventsWithFrozenResolver() public {
        LopmmEngine squad = createSquad(carol, "Squad A");
        uint64 later = uint64(block.timestamp + 2 days);
        vm.prank(dave);
        vm.expectRevert(LopmmEngine.Unauthorized.selector);
        squad.defineEvent(5, keccak256("pitch under 3 minutes"), later, witness);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.InvalidEvent.selector, 5));
        squad.defineEvent(5, keccak256("pitch under 3 minutes"), later, address(0));
        vm.prank(carol);
        squad.defineEvent(5, keccak256("pitch under 3 minutes"), later, witness);
        (LopmmEngine.EventInfo memory info, uint8 state) = squad.eventInfo(5);
        assertEq(info.resolver, witness);
        assertEq(state, 0);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(LopmmEngine.InvalidEvent.selector, 5));
        squad.defineEvent(5, keccak256("changed"), later, carol);
    }

    function testUnfundedCreationRevertsEntirely() public {
        address eve = makeAddr("eve");
        (address predicted,) = factory.predictNext(eve);
        uint256 count = factory.squadCount();
        VertigoFactory.CreateParams memory p = createParams("Unfunded", witness, SQUAD_FUNDING);
        vm.prank(eve);
        vm.expectRevert();
        factory.createSquad(p);
        assertEq(factory.squadCount(), count);
        assertEq(predicted.code.length, 0);
        assertEq(factory.creatorNonce(eve), 0);
        (,,, bool registered) = gate.pools(predicted);
        assertFalse(registered);
    }

    function testCreationGuards() public {
        VertigoFactory.CreateParams memory p = createParams("Squad A", witness, SQUAD_FUNDING);
        vm.prank(carol);
        vm.expectRevert(VertigoFactory.Unauthorized.selector);
        factory.createPublicEngine(p);
        p.funding = 0;
        vm.prank(carol);
        vm.expectRevert(VertigoFactory.InvalidParams.selector);
        factory.createSquad(p);
        p.funding = SQUAD_FUNDING;
        p.name = "";
        vm.prank(carol);
        vm.expectRevert(VertigoFactory.InvalidParams.selector);
        factory.createSquad(p);
        vm.prank(carol);
        vm.expectRevert(CapacityGate.Unauthorized.selector);
        gate.registerEngine(carol, 20e6, true);
    }
}
