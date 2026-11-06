// SPDX-License-Identifier: LicenseRef-Degensoft-SwapVM-1.1
pragma solidity 0.8.30;

import {Aqua} from "aqua/src/Aqua.sol";
import {IAqua} from "aqua/src/interfaces/IAqua.sol";
import {AquaSwapVMRouter} from "swap-vm/src/routers/AquaSwapVMRouter.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {LopmmPricing as Pricing} from "../../src/lopmm/LopmmPricing.sol";
import {LopmmEngine} from "../../src/engine/LopmmEngine.sol";
import {LopmmEngineLens} from "../../src/lopmm/LopmmEngineLens.sol";
import {VertigoPositions} from "../../src/engine/VertigoPositions.sol";
import {CapacityGate} from "../../src/identity/CapacityGate.sol";
import {VertigoFactory} from "../../src/squads/VertigoFactory.sol";
import {EngineFixture} from "./LopmmEngine.t.sol";

contract LopmmEngineV2 is LopmmEngine {
    constructor() LopmmEngine(new LopmmEngineLens()) {}

    function version() external pure returns (uint256) {
        return 2;
    }
}

contract VertigoPositionsV2 is VertigoPositions {
    function version() external pure returns (uint256) {
        return 2;
    }
}

contract CapacityGateV2 is CapacityGate {
    function version() external pure returns (uint256) {
        return 2;
    }
}

contract VertigoFactoryV2 is VertigoFactory {
    function version() external pure returns (uint256) {
        return 2;
    }
}

/// @dev Beacon upgrades move every engine at once; UUPS upgrades keep gate and factory state.
contract UpgradesTest is EngineFixture {
    address internal carol = makeAddr("carol");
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
        publicEngine = engine;
        usdc.mint(carol, 500e6);
        vm.startPrank(carol);
        usdc.approve(address(factory), 500e6);
        (address created,) = factory.createSquad(createParams("Squad A", witness, 500e6));
        vm.stopPrank();
        squad = LopmmEngine(created);
    }

    function use(LopmmEngine target) internal {
        engine = target;
        positions = target.positions();
        order = target.order();
    }

    function testEngineBeaconUpgradeMovesEveryEngineAndKeepsState() public {
        use(publicEngine);
        (uint256 publicId, Pricing.Preview memory pp) = buy(alice, 1, 1, 6e17);
        use(squad);
        (uint256 squadId, Pricing.Preview memory ps) = buy(bob, 3, 3, 4e17);
        bytes memory booksBefore = abi.encode(squad.selectedBooks(3));
        bytes32 hashBefore = squad.strategyHash();

        address engineV2 = address(new LopmmEngineV2());
        vm.prank(operator);
        engineBeacon.upgradeTo(engineV2);
        assertEq(LopmmEngineV2(address(publicEngine)).version(), 2);
        assertEq(LopmmEngineV2(address(squad)).version(), 2);

        assertEq(squad.stateVersion(), 1);
        assertEq(squad.reservedUsdc(), ps.maximumPayoutUsdc);
        assertEq(publicEngine.reservedUsdc(), pp.maximumPayoutUsdc);
        assertEq(abi.encode(squad.selectedBooks(3)), booksBefore);
        assertEq(squad.strategyHash(), hashBefore);
        assertEq(squad.strategyHash(), router.hash(squad.order()));
        assertEq(squad.owner(), carol);

        // Trading and claims keep working on upgraded logic.
        use(squad);
        buy(bob, 3, 3, 5e17);
        assertEq(squad.stateVersion(), 2);
        vm.warp(closesAt);
        vm.startPrank(witness);
        squad.resolve(0, 1);
        squad.resolve(1, 1);
        vm.stopPrank();
        vm.prank(bob);
        assertEq(squad.claim(squadId), ps.payoutsUsdc[3]);
        vm.prank(resolver);
        publicEngine.resolve(0, 1);
        vm.prank(alice);
        assertEq(publicEngine.claim(publicId), pp.payoutsUsdc[1]);
    }

    function testPositionsBeaconUpgradeKeepsRecords() public {
        use(squad);
        (uint256 id, Pricing.Preview memory p) = buy(alice, 5, 3, 4e17);
        VertigoPositions token = squad.positions();
        string memory uriBefore = token.tokenURI(id);
        address positionsV2 = address(new VertigoPositionsV2());
        vm.prank(operator);
        positionsBeacon.upgradeTo(positionsV2);
        assertEq(VertigoPositionsV2(address(token)).version(), 2);
        assertEq(token.ownerOf(id), alice);
        assertEq(token.tokenURI(id), uriBefore);
        assertEq(token.position(id).payoutsWad, p.payoutsWad);
        assertEq(token.name(), "Squad A");
        assertEq(token.nextId(), id + 1);
    }

    function testOnlyOwnerUpgradesBeacons() public {
        address engineV2 = address(new LopmmEngineV2());
        address positionsV2 = address(new VertigoPositionsV2());
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, carol));
        engineBeacon.upgradeTo(engineV2);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, carol));
        positionsBeacon.upgradeTo(positionsV2);
    }

    function testGateUpgradeKeepsCountersBindingsAndVoucherDomain() public {
        use(publicEngine);
        (, Pricing.Preview memory p) = buy(alice, 1, 1, 6e17);
        bytes32 human = keccak256(abi.encode("human", alice));
        uint64 epoch = gate.currentEpoch();
        address v2 = address(new CapacityGateV2());
        vm.prank(carol);
        vm.expectRevert(CapacityGate.Unauthorized.selector);
        gate.upgradeToAndCall(v2, "");
        vm.prank(operator);
        gate.upgradeToAndCall(v2, "");
        assertEq(CapacityGateV2(address(gate)).version(), 2);
        assertEq(gate.promotionalSpent(human, epoch), p.totalPaymentUsdc);
        assertEq(gate.walletOf(human), alice);
        assertTrue(gate.registrars(address(factory)));
        // Same proxy address, so vouchers signed for it stay valid after the upgrade.
        (, Pricing.Preview memory next) = buy(alice, 1, 1, p.quoteAfterWad[1] + 2e16);
        assertEq(gate.promotionalSpent(human, epoch), p.totalPaymentUsdc + next.totalPaymentUsdc);
    }

    function testFactoryUpgradeKeepsRegistryAndCreation() public {
        uint256 count = factory.squadCount();
        address v2 = address(new VertigoFactoryV2());
        vm.prank(carol);
        vm.expectRevert(VertigoFactory.Unauthorized.selector);
        factory.upgradeToAndCall(v2, "");
        vm.prank(operator);
        factory.upgradeToAndCall(v2, "");
        assertEq(VertigoFactoryV2(address(factory)).version(), 2);
        assertEq(factory.squadCount(), count);
        assertTrue(factory.isEngine(address(squad)));
        assertEq(factory.owner(), operator);
        usdc.mint(carol, 100e6);
        vm.startPrank(carol);
        usdc.approve(address(factory), 100e6);
        factory.createSquad(createParams("Squad B", witness, 100e6));
        vm.stopPrank();
        assertEq(factory.squadCount(), count + 1);
    }

    function testImplementationsAndProxiesCannotBeReinitialized() public {
        CapacityGate gateImpl = new CapacityGate();
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        gateImpl.initialize(carol, carol, 1);
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        gate.initialize(carol, carol, 1);
        VertigoFactory factoryImpl = new VertigoFactory();
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        factoryImpl.initialize(
            address(engineBeacon),
            address(positionsBeacon),
            aqua,
            address(router),
            usdc,
            gate,
            carol,
            1
        );
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        factory.initialize(
            address(engineBeacon),
            address(positionsBeacon),
            aqua,
            address(router),
            usdc,
            gate,
            carol,
            1
        );
    }

    function testOwnershipTransferMovesUpgradeRights() public {
        vm.prank(operator);
        factory.transferOwnership(carol);
        address v2 = address(new VertigoFactoryV2());
        vm.prank(operator);
        vm.expectRevert(VertigoFactory.Unauthorized.selector);
        factory.upgradeToAndCall(v2, "");
        vm.prank(carol);
        factory.upgradeToAndCall(v2, "");
        assertEq(VertigoFactoryV2(address(factory)).version(), 2);
    }
}
