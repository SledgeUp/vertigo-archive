// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {
    SquadVoteResolver,
    IVoteFactory,
    IUniversalResolver
} from "../src/settlement/SquadVoteResolver.sol";

/// @notice Upgrades the SquadVoteResolver proxy in place to v2 (ENS outcome import), configures
/// the factory and Universal Resolver atomically, and binds the Mumbai squad to its ENS name.
/// Reads MANIFEST_PATH, DEPLOYER_PRIVATE_KEY (the upgrade owner), UNIVERSAL_RESOLVER and
/// SQUAD_ENS_DNS_NAME (DNS wire format). Writes the new implementation to the manifest.
contract UpgradeVotingEns is Script {
    using stdJson for string;

    function run() external returns (address implementation) {
        string memory path = vm.envOr("MANIFEST_PATH", string("../../deployments/11155111.json"));
        string memory json = vm.readFile(path);
        require(json.readUint(".chainId") == block.chainid, "Manifest is for another chain");
        SquadVoteResolver voter = SquadVoteResolver(json.readAddress(".voteResolver"));
        address factory = json.readAddress(".factory");
        address squad = json.readAddress(".squadEngine");
        address universal =
            vm.envOr("UNIVERSAL_RESOLVER", address(0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe));
        bytes memory squadName = vm.envOr(
            "SQUAD_ENS_DNS_NAME",
            bytes(hex"066d756d626169137665727469676f2d6d756d6261692d323032360365746800")
        );
        uint256 key = vm.envUint("DEPLOYER_PRIVATE_KEY");
        require(voter.owner() == vm.addr(key), "Not the upgrade owner");

        vm.startBroadcast(key);
        implementation = address(new SquadVoteResolver());
        voter.upgradeToAndCall(
            implementation,
            abi.encodeCall(
                SquadVoteResolver.initializeEns,
                (IVoteFactory(factory), IUniversalResolver(universal))
            )
        );
        voter.registerEnsName(squad, squadName);
        vm.stopBroadcast();

        require(address(voter.factory()) == factory, "Bad factory");
        require(address(voter.universalResolver()) == universal, "Bad universal resolver");
        require(keccak256(voter.ensNameOf(squad)) == keccak256(squadName), "Name not bound");
        vm.writeJson(vm.toString(implementation), path, ".voteResolverImplementation");
    }
}
