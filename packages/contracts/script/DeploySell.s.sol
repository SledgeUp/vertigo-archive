// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {UpgradeableBeacon} from "@openzeppelin/contracts/proxy/beacon/UpgradeableBeacon.sol";
import {LopmmEngine} from "../src/engine/LopmmEngine.sol";
import {LopmmEngineLens} from "../src/lopmm/LopmmEngineLens.sol";
import {VertigoPositions} from "../src/engine/VertigoPositions.sol";

/// @notice Sell-back rollout on Sepolia: deploys LopmmEngineLens and the sell-capable LopmmEngine
/// and VertigoPositions implementations, then points both beacons at them. Engine state, venue
/// modes and every position record are untouched. Run DeployUniswapVenue STEP=hook afterwards for
/// a hook that routes sells. Env: DEPLOYER_PRIVATE_KEY (beacon owner).
contract DeploySell is Script {
    using stdJson for string;

    function run() external {
        string memory path = vm.envOr("MANIFEST_PATH", string("../../deployments/11155111.json"));
        string memory json = vm.readFile(path);
        require(json.readUint(".chainId") == block.chainid, "Manifest is for another chain");
        uint256 key = vm.envUint("DEPLOYER_PRIVATE_KEY");
        UpgradeableBeacon engineBeacon = UpgradeableBeacon(json.readAddress(".engineBeacon"));
        UpgradeableBeacon positionsBeacon = UpgradeableBeacon(json.readAddress(".positionsBeacon"));
        require(engineBeacon.owner() == vm.addr(key), "Deployer is not the engine beacon owner");
        require(positionsBeacon.owner() == vm.addr(key), "Deployer is not the positions owner");
        LopmmEngine squad = LopmmEngine(json.readAddress(".squadEngine"));
        uint8 mode = squad.venueMode();
        uint64 version = squad.stateVersion();

        vm.startBroadcast(key);
        LopmmEngineLens lens = new LopmmEngineLens();
        address engineImplementation = address(new LopmmEngine(lens));
        engineBeacon.upgradeTo(engineImplementation);
        address positionsImplementation = address(new VertigoPositions());
        positionsBeacon.upgradeTo(positionsImplementation);
        vm.stopBroadcast();

        require(address(squad.lens()) == address(lens), "Engine beacon not upgraded");
        require(squad.venueMode() == mode && squad.stateVersion() == version, "State changed");
        require(positionsBeacon.implementation() == positionsImplementation, "Positions");
        vm.writeJson(vm.toString(engineImplementation), path, ".engineImplementation");
        vm.writeJson(vm.toString(address(lens)), path, ".sell.lens");
        vm.writeJson(vm.toString(engineImplementation), path, ".sell.engineImplementation");
        vm.writeJson(vm.toString(positionsImplementation), path, ".sell.positionsImplementation");
    }
}
