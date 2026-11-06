// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {UpgradeableBeacon} from "@openzeppelin/contracts/proxy/beacon/UpgradeableBeacon.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {LopmmEngine} from "../src/engine/LopmmEngine.sol";
import {LopmmEngineLens} from "../src/lopmm/LopmmEngineLens.sol";
import {VertigoFactory} from "../src/squads/VertigoFactory.sol";
import {VertigoUniswapHook, IVertigoEngine} from "../src/adapters/uniswap/VertigoUniswapHook.sol";

/// @notice Uniswap v4 venue rollout on Sepolia, in two steps selected by STEP:
///   STEP=upgrade  deploys the venue-aware LopmmEngine and points the engine beacon at it. Every
///                 engine keeps venueMode 0 (1inch only), so live Aqua trading is unchanged.
///   STEP=hook     mines a CREATE2 salt whose address carries the hook flags, deploys
///                 VertigoUniswapHook, trusts the Universal Routers, registers one pool per
///                 factory engine and sets DEMO_ENGINE (default: the Mumbai squad) to mode 2.
/// Env: DEPLOYER_PRIVATE_KEY (beacon, engine and hook owner). Writes receipts to the manifest.
contract DeployUniswapVenue is Script {
    using stdJson for string;

    IPoolManager internal constant POOL_MANAGER =
        IPoolManager(0xE03A1074c86CFeDd5C142C4F04F1a1536e203543);
    address internal constant UNIVERSAL_ROUTER = 0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b;
    address internal constant UNIVERSAL_ROUTER_212 = 0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3;
    address internal constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    uint160 internal constant FLAG_MASK = (1 << 14) - 1;

    function run() external {
        string memory path = vm.envOr("MANIFEST_PATH", string("../../deployments/11155111.json"));
        string memory json = vm.readFile(path);
        require(json.readUint(".chainId") == block.chainid, "Manifest is for another chain");
        uint256 key = vm.envUint("DEPLOYER_PRIVATE_KEY");
        string memory step = vm.envString("STEP");
        if (keccak256(bytes(step)) == keccak256("upgrade")) upgrade(json, path, key);
        else if (keccak256(bytes(step)) == keccak256("hook")) deployHook(json, path, key);
        else revert("STEP must be upgrade or hook");
    }

    function upgrade(string memory json, string memory path, uint256 key) internal {
        UpgradeableBeacon beacon = UpgradeableBeacon(json.readAddress(".engineBeacon"));
        require(beacon.owner() == vm.addr(key), "Deployer is not the beacon owner");
        vm.startBroadcast(key);
        address implementation = address(new LopmmEngine(new LopmmEngineLens()));
        beacon.upgradeTo(implementation);
        vm.stopBroadcast();
        require(beacon.implementation() == implementation, "Beacon not upgraded");
        require(LopmmEngine(json.readAddress(".squadEngine")).venueMode() == 0, "Mode changed");
        vm.writeJson(vm.toString(implementation), path, ".engineImplementation");
        vm.writeJson(vm.toString(implementation), path, ".uniswap.engineVenueImplementation");
    }

    function deployHook(string memory json, string memory path, uint256 key) internal {
        address operator = vm.addr(key);
        bytes32 initHash = keccak256(
            abi.encodePacked(
                type(VertigoUniswapHook).creationCode, abi.encode(POOL_MANAGER, operator)
            )
        );
        uint160 flags = uint160((1 << 13) | (1 << 11) | (1 << 7) | (1 << 3));
        bytes32 salt;
        address predicted;
        for (uint256 i; i < 500_000; i++) {
            predicted = vm.computeCreate2Address(bytes32(i), initHash);
            if (uint160(predicted) & FLAG_MASK == flags && predicted.code.length == 0) {
                salt = bytes32(i);
                break;
            }
            require(i < 499_999, "No salt found");
        }

        VertigoFactory factory = VertigoFactory(json.readAddress(".factory"));
        address demo = vm.envOr("DEMO_ENGINE", json.readAddress(".squadEngine"));
        uint256 count = factory.squadCount();

        vm.startBroadcast(key);
        VertigoUniswapHook hook = new VertigoUniswapHook{salt: salt}(POOL_MANAGER, operator);
        require(address(hook) == predicted, "Unexpected hook address");
        hook.setRouter(UNIVERSAL_ROUTER, true);
        hook.setRouter(UNIVERSAL_ROUTER_212, true);
        for (uint256 i; i < count; i++) {
            address engine = factory.squadAt(i).engine;
            PoolId id = hook.registerEngine(IVertigoEngine(engine));
            vm.writeJson(
                vm.toString(PoolId.unwrap(id)),
                path,
                string.concat(".uniswap.pools.", vm.toString(engine))
            );
        }
        LopmmEngine(demo).setVenue(2, address(hook));
        vm.stopBroadcast();

        vm.writeJson(vm.toString(address(hook)), path, ".uniswap.hook");
        vm.writeJson(vm.toString(address(POOL_MANAGER)), path, ".uniswap.poolManager");
        vm.writeJson(vm.toString(UNIVERSAL_ROUTER), path, ".uniswap.universalRouter");
        vm.writeJson(vm.toString(PERMIT2), path, ".uniswap.permit2");
    }
}
