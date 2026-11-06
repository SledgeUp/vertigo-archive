// SPDX-License-Identifier: LicenseRef-Degensoft-SwapVM-1.1
pragma solidity 0.8.30;

import {Script} from "forge-std/Script.sol";
import {IAqua} from "aqua/src/interfaces/IAqua.sol";
import {AquaSwapVMRouter} from "swap-vm/src/routers/AquaSwapVMRouter.sol";
import {LopmmPricing as Pricing} from "../src/lopmm/LopmmPricing.sol";
import {LopmmEngine} from "../src/engine/LopmmEngine.sol";
import {LopmmEngineLens} from "../src/lopmm/LopmmEngineLens.sol";
import {VertigoPositions} from "../src/engine/VertigoPositions.sol";
import {CapacityGate} from "../src/identity/CapacityGate.sol";
import {VertigoTestCollateral} from "../src/spike/VertigoTestCollateral.sol";
import {VertigoFactory} from "../src/squads/VertigoFactory.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {UpgradeableBeacon} from "@openzeppelin/contracts/proxy/beacon/UpgradeableBeacon.sol";

/// @notice Deploys the engine stack on Sepolia (or an anvil fork of it) against the official Aqua
/// registry: a redeployed stock v1.0.2 router bound to it, engine/positions implementations, the
/// gate and the factory, then creates the public engine as a factory clone.
/// Reads DEPLOYER_PRIVATE_KEY (or DEPLOYER_ADDRESS for a dry run) and CAPACITY_SIGNER_ADDRESS (or derives it from
/// CAPACITY_SIGNER_PRIVATE_KEY) at runtime. Writes MANIFEST_PATH (default
/// ../../deployments/local-11155111.json, ignored by git); public manifests are written by hand
/// from real receipts.
contract DeployEngine is Script {
    address internal constant REGISTRY = 0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a;
    bytes32 internal constant REGISTRY_CODEHASH =
        0x720bc02d220db318164dc3bade86eec1f3655bdc00fc1174de7d816a95c341f8;
    address internal constant SEPOLIA_WETH = 0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14;

    struct Deployment {
        AquaSwapVMRouter router;
        VertigoTestCollateral collateral;
        VertigoPositions positions;
        CapacityGate gate;
        LopmmEngine engine;
        VertigoFactory factory;
        address engineImplementation;
        UpgradeableBeacon engineBeacon;
        UpgradeableBeacon positionsBeacon;
        LopmmEngine squadEngine;
        VertigoPositions squadPositions;
    }

    function run() external returns (Deployment memory d) {
        require(block.chainid == 11155111, "Sepolia or Sepolia fork required");
        require(REGISTRY.codehash == REGISTRY_CODEHASH, "Unexpected registry code");
        // DEPLOYER_PRIVATE_KEY broadcasts; DEPLOYER_ADDRESS alone allows a keyless dry run.
        uint256 key = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        address operator = key == 0 ? vm.envAddress("DEPLOYER_ADDRESS") : vm.addr(key);
        address signer = vm.envOr("CAPACITY_SIGNER_ADDRESS", address(0));
        if (signer == address(0)) signer = vm.addr(vm.envUint("CAPACITY_SIGNER_PRIVATE_KEY"));
        uint64 closesAt = uint64(block.timestamp + vm.envOr("EVENT_DURATION", uint256(1 days)));

        if (key == 0) vm.startBroadcast(operator);
        else vm.startBroadcast(key);
        d.router = new AquaSwapVMRouter(REGISTRY, SEPOLIA_WETH, operator, "Vertigo SwapVM", "1.0.2");
        d.collateral = new VertigoTestCollateral();
        // Upgradeable: gate and factory behind UUPS proxies; every engine / positions token is a
        // BeaconProxy. The deployer owns all upgrade rights (transferable to a multisig later).
        d.gate = CapacityGate(
            address(
                new ERC1967Proxy(
                    address(new CapacityGate()),
                    abi.encodeCall(CapacityGate.initialize, (operator, signer, 40e6))
                )
            )
        );
        // ENGINE_IMPLEMENTATION reuses an already-deployed implementation (e.g. a probe deploy).
        d.engineImplementation = vm.envOr("ENGINE_IMPLEMENTATION", address(0));
        if (d.engineImplementation == address(0)) {
            d.engineImplementation = address(new LopmmEngine(new LopmmEngineLens()));
        }
        d.engineBeacon = new UpgradeableBeacon(d.engineImplementation, operator);
        d.positionsBeacon = new UpgradeableBeacon(address(new VertigoPositions()), operator);
        d.factory = VertigoFactory(
            address(
                new ERC1967Proxy(
                    address(new VertigoFactory()),
                    abi.encodeCall(
                        VertigoFactory.initialize,
                        (
                            address(d.engineBeacon),
                            address(d.positionsBeacon),
                            IAqua(REGISTRY),
                            address(d.router),
                            d.collateral,
                            d.gate,
                            operator,
                            20e6
                        )
                    )
                )
            )
        );
        d.gate.setRegistrar(address(d.factory), true);

        VertigoFactory.CreateParams memory p;
        p.name = "Vertigo Public";
        p.config = Pricing.Config(8, 100e18, 30, 2e16);
        p.funding = vm.envOr("ENGINE_FUNDING", uint256(10_000e6));
        p.events = new LopmmEngine.EventSpec[](3);
        p.events[0] = LopmmEngine.EventSpec(
            0, keccak256("ETH/USD higher at close than at open"), closesAt, operator
        );
        p.events[1] = LopmmEngine.EventSpec(
            1, keccak256("BTC/USD higher at close than at open"), closesAt, operator
        );
        p.events[2] = LopmmEngine.EventSpec(
            2, keccak256("ETH outperforms BTC over the window"), closesAt, operator
        );
        d.collateral.mint(operator, p.funding);
        d.collateral.approve(address(d.factory), p.funding);
        (address engine, address positions) = d.factory.createPublicEngine(p);
        d.engine = LopmmEngine(engine);
        d.positions = VertigoPositions(positions);

        // Optional demo squad linked to B's ENS name (SQUAD_ENS_NODE = namehash of the squad name).
        bytes32 ensNode = vm.envOr("SQUAD_ENS_NODE", bytes32(0));
        if (ensNode != 0) {
            VertigoFactory.CreateParams memory q;
            q.name = vm.envOr("SQUAD_NAME", string("mumbai.vertigo-mumbai-2026.eth"));
            q.ensNode = ensNode;
            q.config = Pricing.Config(8, 100e18, 30, 2e16);
            q.funding = vm.envOr("SQUAD_FUNDING", uint256(2_000e6));
            q.events = new LopmmEngine.EventSpec[](3);
            q.events[0] = LopmmEngine.EventSpec(
                0,
                keccak256("Squad finishes its prepared pitch within three minutes"),
                closesAt,
                operator
            );
            q.events[1] = LopmmEngine.EventSpec(
                1,
                keccak256("Squad completes a fresh quote-trade-resolution-claim in five minutes"),
                closesAt,
                operator
            );
            q.events[2] = LopmmEngine.EventSpec(
                2, keccak256("At least three people attend the squad demo"), closesAt, operator
            );
            d.collateral.mint(operator, q.funding);
            d.collateral.approve(address(d.factory), q.funding);
            (address squad, address squadPositions) = d.factory.createSquad(q);
            d.squadEngine = LopmmEngine(squad);
            d.squadPositions = VertigoPositions(squadPositions);
        }
        vm.stopBroadcast();

        writeManifest(d, operator, signer, closesAt);
    }

    function writeManifest(Deployment memory d, address operator, address signer, uint64 closesAt)
        internal
    {
        string memory m = "manifest";
        vm.serializeUint(m, "chainId", block.chainid);
        vm.serializeUint(m, "deployedAtBlock", block.number);
        vm.serializeAddress(m, "aquaRegistry", REGISTRY);
        vm.serializeAddress(m, "router", address(d.router));
        vm.serializeAddress(m, "collateral", address(d.collateral));
        vm.serializeAddress(m, "positions", address(d.positions));
        vm.serializeAddress(m, "gate", address(d.gate));
        vm.serializeAddress(m, "factory", address(d.factory));
        vm.serializeAddress(m, "engineImplementation", d.engineImplementation);
        vm.serializeAddress(m, "engineBeacon", address(d.engineBeacon));
        vm.serializeAddress(m, "positionsBeacon", address(d.positionsBeacon));
        vm.serializeAddress(m, "upgradeOwner", operator);
        vm.serializeAddress(m, "operator", operator);
        vm.serializeAddress(m, "resolver", operator);
        vm.serializeAddress(m, "capacitySigner", signer);
        vm.serializeUint(m, "eventsCloseAt", closesAt);
        vm.serializeBytes32(m, "strategyHash", d.engine.strategyHash());
        vm.serializeAddress(m, "squadEngine", address(d.squadEngine));
        vm.serializeAddress(m, "squadPositions", address(d.squadPositions));
        string memory json = vm.serializeAddress(m, "engine", address(d.engine));
        vm.writeJson(
            json, vm.envOr("MANIFEST_PATH", string("../../deployments/local-11155111.json"))
        );
    }
}
