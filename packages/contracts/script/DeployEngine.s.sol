// SPDX-License-Identifier: LicenseRef-Degensoft-SwapVM-1.1
pragma solidity 0.8.30;

import {Script} from "forge-std/Script.sol";
import {IAqua} from "aqua/src/interfaces/IAqua.sol";
import {AquaSwapVMRouter} from "swap-vm/src/routers/AquaSwapVMRouter.sol";
import {LopmmPricing as Pricing} from "../src/lopmm/LopmmPricing.sol";
import {LopmmEngine} from "../src/engine/LopmmEngine.sol";
import {VertigoPositions} from "../src/engine/VertigoPositions.sol";
import {CapacityGate} from "../src/identity/CapacityGate.sol";
import {VertigoTestCollateral} from "../src/spike/VertigoTestCollateral.sol";
import {VertigoFactory} from "../src/squads/VertigoFactory.sol";

/// @notice Deploys the engine stack on Sepolia (or an anvil fork of it) against the official Aqua
/// registry: a redeployed stock v1.0.2 router bound to it, engine/positions implementations, the
/// gate and the factory, then creates the public engine as a factory clone.
/// Reads DEPLOYER_PRIVATE_KEY and CAPACITY_SIGNER_ADDRESS (or derives it from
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
    }

    function run() external returns (Deployment memory d) {
        require(block.chainid == 11155111, "Sepolia or Sepolia fork required");
        require(REGISTRY.codehash == REGISTRY_CODEHASH, "Unexpected registry code");
        uint256 key = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address operator = vm.addr(key);
        address signer = vm.envOr("CAPACITY_SIGNER_ADDRESS", address(0));
        if (signer == address(0)) signer = vm.addr(vm.envUint("CAPACITY_SIGNER_PRIVATE_KEY"));
        uint64 closesAt = uint64(block.timestamp + vm.envOr("EVENT_DURATION", uint256(1 days)));

        vm.startBroadcast(key);
        d.router = new AquaSwapVMRouter(REGISTRY, SEPOLIA_WETH, operator, "Vertigo SwapVM", "1.0.2");
        d.collateral = new VertigoTestCollateral();
        d.gate = new CapacityGate(operator, signer, 40e6);
        d.engineImplementation = address(new LopmmEngine());
        d.factory = new VertigoFactory(
            d.engineImplementation,
            address(new VertigoPositions()),
            IAqua(REGISTRY),
            address(d.router),
            d.collateral,
            d.gate,
            operator,
            20e6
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
        vm.serializeAddress(m, "operator", operator);
        vm.serializeAddress(m, "resolver", operator);
        vm.serializeAddress(m, "capacitySigner", signer);
        vm.serializeUint(m, "eventsCloseAt", closesAt);
        vm.serializeBytes32(m, "strategyHash", d.engine.strategyHash());
        string memory json = vm.serializeAddress(m, "engine", address(d.engine));
        vm.writeJson(
            json, vm.envOr("MANIFEST_PATH", string("../../deployments/local-11155111.json"))
        );
    }
}
