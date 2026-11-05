// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {SquadVoteResolver, IVoteRegistry, IVoteGate} from "../src/settlement/SquadVoteResolver.sol";

/// @notice Deploys SquadVoteResolver (UUPS) bound to the manifest's registry and gate and writes
/// `voteResolver` back. Reads MANIFEST_PATH (default ../../deployments/11155111.json) and
/// DEPLOYER_PRIVATE_KEY (becomes the upgrade owner). New subjective squad events name the proxy
/// as their resolver; existing events keep theirs.
contract DeployVoting is Script {
    using stdJson for string;

    function run() external returns (SquadVoteResolver voter) {
        string memory path = vm.envOr("MANIFEST_PATH", string("../../deployments/11155111.json"));
        string memory json = vm.readFile(path);
        require(json.readUint(".chainId") == block.chainid, "Manifest is for another chain");
        address registry = json.readAddress(".registry");
        address gate = json.readAddress(".gate");
        uint256 key = vm.envUint("DEPLOYER_PRIVATE_KEY");

        vm.startBroadcast(key);
        voter = SquadVoteResolver(
            address(
                new ERC1967Proxy(
                    address(new SquadVoteResolver()),
                    abi.encodeCall(
                        SquadVoteResolver.initialize,
                        (vm.addr(key), IVoteRegistry(registry), IVoteGate(gate))
                    )
                )
            )
        );
        vm.stopBroadcast();

        require(address(voter.registry()) == registry && address(voter.gate()) == gate, "Bad init");
        vm.writeJson(vm.toString(address(voter)), path, ".voteResolver");
    }
}
