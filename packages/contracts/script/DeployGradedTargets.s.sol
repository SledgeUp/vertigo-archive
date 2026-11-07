// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {UpgradeableBeacon} from "@openzeppelin/contracts/proxy/beacon/UpgradeableBeacon.sol";
import {LopmmEngine} from "../src/engine/LopmmEngine.sol";
import {LopmmEngineLens} from "../src/lopmm/LopmmEngineLens.sol";
import {VertigoFactory} from "../src/squads/VertigoFactory.sol";

/// @notice Graded-payout rollout on Sepolia: deploys a lens with the graded target rule and an
/// engine implementation bound to it, points the engine beacon at it, then switches every
/// deployer-owned engine to graded targets (enableGradedTargets). Engine state, positions and
/// their stored payouts are unchanged; engines owned by others keep the proportional rule until
/// their owner switches. Env: DEPLOYER_PRIVATE_KEY (beacon and engine owner).
contract DeployGradedTargets is Script {
    using stdJson for string;

    function run() external {
        string memory path = vm.envOr("MANIFEST_PATH", string("../../deployments/11155111.json"));
        string memory json = vm.readFile(path);
        require(json.readUint(".chainId") == block.chainid, "Manifest is for another chain");
        uint256 key = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address operator = vm.addr(key);
        UpgradeableBeacon beacon = UpgradeableBeacon(json.readAddress(".engineBeacon"));
        require(beacon.owner() == operator, "Deployer is not the engine beacon owner");
        VertigoFactory factory = VertigoFactory(json.readAddress(".factory"));
        uint256 count = factory.squadCount();
        LopmmEngine squad = LopmmEngine(json.readAddress(".squadEngine"));
        uint64 version = squad.stateVersion();

        vm.startBroadcast(key);
        LopmmEngineLens lens = new LopmmEngineLens();
        address implementation = address(new LopmmEngine(lens));
        beacon.upgradeTo(implementation);
        uint256 switched;
        for (uint256 i; i < count; i++) {
            LopmmEngine engine = LopmmEngine(factory.squadAt(i).engine);
            if (engine.owner() == operator && !engine.gradedTargets()) {
                engine.enableGradedTargets();
                switched++;
            }
        }
        vm.stopBroadcast();

        require(address(squad.lens()) == address(lens), "Engine beacon not upgraded");
        require(squad.gradedTargets() && squad.gradedFromVersion() == version, "Not switched");
        vm.writeJson(vm.toString(implementation), path, ".engineImplementation");
        vm.writeJson(vm.toString(address(lens)), path, ".gradedTargets.lens");
        vm.writeJson(vm.toString(implementation), path, ".gradedTargets.engineImplementation");
        vm.writeJson(vm.toString(switched), path, ".gradedTargets.enginesSwitched");
    }
}
