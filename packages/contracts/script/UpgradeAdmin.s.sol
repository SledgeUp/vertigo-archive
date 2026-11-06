// SPDX-License-Identifier: LicenseRef-Degensoft-SwapVM-1.1
pragma solidity 0.8.30;

import {Script} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {UpgradeableBeacon} from "@openzeppelin/contracts/proxy/beacon/UpgradeableBeacon.sol";
import {LopmmEngine} from "../src/engine/LopmmEngine.sol";
import {LopmmEngineLens} from "../src/lopmm/LopmmEngineLens.sol";
import {VertigoRegistry} from "../src/registry/VertigoRegistry.sol";

/// @notice Admin-portal rollout on an existing deployment: upgrades every engine (beacon) to the
/// implementation with closeAndResolve, deploys VertigoRegistry behind a UUPS proxy and publishes
/// the readable criteria of the initial events. Reads MANIFEST_PATH (default
/// ../../deployments/11155111.json) and DEPLOYER_PRIVATE_KEY (the beacon owner); writes the new
/// addresses back into the manifest.
contract UpgradeAdmin is Script {
    using stdJson for string;

    function run() external returns (address implementation, VertigoRegistry registry) {
        string memory path = vm.envOr("MANIFEST_PATH", string("../../deployments/11155111.json"));
        string memory json = vm.readFile(path);
        require(json.readUint(".chainId") == block.chainid, "Manifest is for another chain");
        UpgradeableBeacon beacon = UpgradeableBeacon(json.readAddress(".engineBeacon"));
        address engine = json.readAddress(".engine");
        address squad = json.readAddress(".squadEngine");
        uint256 key = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address operator = vm.addr(key);
        require(beacon.owner() == operator, "Deployer is not the beacon owner");

        vm.startBroadcast(key);
        implementation = address(new LopmmEngine(new LopmmEngineLens()));
        beacon.upgradeTo(implementation);
        registry = VertigoRegistry(
            address(
                new ERC1967Proxy(
                    address(new VertigoRegistry()),
                    abi.encodeCall(VertigoRegistry.initialize, (operator))
                )
            )
        );
        registry.setEventText(engine, 0, "ETH/USD higher at close than at open");
        registry.setEventText(engine, 1, "BTC/USD higher at close than at open");
        registry.setEventText(engine, 2, "ETH outperforms BTC over the window");
        if (squad != address(0)) {
            registry.setEventText(
                squad, 0, "Squad finishes its prepared pitch within three minutes"
            );
            registry.setEventText(
                squad, 1, "Squad completes a fresh quote-trade-resolution-claim in five minutes"
            );
            registry.setEventText(squad, 2, "At least three people attend the squad demo");
        }
        vm.stopBroadcast();

        require(beacon.implementation() == implementation, "Beacon not upgraded");
        vm.writeJson(vm.toString(implementation), path, ".engineImplementation");
        vm.writeJson(vm.toString(address(registry)), path, ".registry");
    }
}
