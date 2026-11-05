// SPDX-License-Identifier: LicenseRef-Degensoft-Aqua-Source-1.1
pragma solidity 0.8.30;

import {Script} from "forge-std/Script.sol";
import {IAqua} from "aqua/src/interfaces/IAqua.sol";
import {VertigoTestCollateral} from "../src/spike/VertigoTestCollateral.sol";
import {AquaSmokeVault} from "../src/spike/AquaSmokeVault.sol";
import {AquaSmokeApp} from "../src/spike/AquaSmokeApp.sol";

/// @notice Sepolia-only preparation script. No broadcast was performed during development.
contract DeployAquaSmoke is Script {
    function run()
        external
        returns (VertigoTestCollateral token, AquaSmokeVault vault, AquaSmokeApp app)
    {
        require(block.chainid == 11155111, "Sepolia required");
        address registry = 0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a;
        require(
            registry.codehash == 0x720bc02d220db318164dc3bade86eec1f3655bdc00fc1174de7d816a95c341f8,
            "Unexpected registry code"
        );
        uint256 key = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address operator = vm.addr(key);
        vm.startBroadcast(key);
        token = new VertigoTestCollateral();
        app = new AquaSmokeApp(IAqua(registry), token, operator, 1e6, 2e6);
        vault = new AquaSmokeVault(IAqua(registry), token, address(app), operator);
        token.mint(address(vault), 100e6);
        vault.activate();
        app.initialize(vault);
        vm.stopBroadcast();
    }
}
