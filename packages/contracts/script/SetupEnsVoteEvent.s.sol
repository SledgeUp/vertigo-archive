// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {LopmmEngine} from "../src/engine/LopmmEngine.sol";
import {VertigoRegistry} from "../src/registry/VertigoRegistry.sol";
import {SquadVoteResolver} from "../src/settlement/SquadVoteResolver.sol";

/// @notice Public ENS-import test: defines a Mumbai event resolved by the SquadVoteResolver,
/// publishes its text, adds the given members (each must already be gate-verified) and opens the
/// vote with the given proposer. Fails before broadcasting if fewer than three distinct verified
/// humans would form the electorate. Env: DEPLOYER_PRIVATE_KEY, EVENT_ID, CLOSES_AT (unix),
/// PROPOSER, MEMBERS (comma-separated), QUESTION.
contract SetupEnsVoteEvent is Script {
    using stdJson for string;

    function run() external {
        string memory json =
            vm.readFile(vm.envOr("MANIFEST_PATH", string("../../deployments/11155111.json")));
        require(json.readUint(".chainId") == block.chainid, "Manifest is for another chain");
        LopmmEngine engine = LopmmEngine(json.readAddress(".squadEngine"));
        VertigoRegistry registry = VertigoRegistry(json.readAddress(".registry"));
        SquadVoteResolver voter = SquadVoteResolver(json.readAddress(".voteResolver"));
        uint8 eventId = uint8(vm.envUint("EVENT_ID"));
        uint64 closesAt = uint64(vm.envUint("CLOSES_AT"));
        address proposer = vm.envAddress("PROPOSER");
        address[] memory members = vm.envAddress("MEMBERS", ",");
        string memory question = vm.envString("QUESTION");
        uint256 key = vm.envUint("DEPLOYER_PRIVATE_KEY");

        (LopmmEngine.EventInfo memory info,) = engine.eventInfo(eventId);
        require(info.criteriaHash == 0, "Event ID already defined");
        require(closesAt > block.timestamp + 10 minutes, "Close too soon");
        require(voter.ensNameOf(address(engine)).length > 0, "Engine has no ENS name");
        bytes32[] memory humans = new bytes32[](members.length);
        uint256 distinct;
        for (uint256 i; i < members.length; i++) {
            bytes32 human = voter.gate().humanOf(members[i]);
            require(human != 0, "Member not gate-verified");
            bool seen;
            for (uint256 j; j < distinct; j++) {
                seen = seen || humans[j] == human;
            }
            if (!seen) humans[distinct++] = human;
        }
        require(distinct >= voter.MIN_ELECTORATE(), "Need three distinct verified humans");

        address[] memory toAdd = new address[](members.length);
        uint256 count;
        for (uint256 i; i < members.length; i++) {
            if (!registry.isMember(address(engine), members[i])) toAdd[count++] = members[i];
        }
        assembly ("memory-safe") {
            mstore(toAdd, count)
        }

        vm.startBroadcast(key);
        engine.defineEvent(eventId, keccak256(bytes(question)), closesAt, address(voter));
        registry.setEventText(address(engine), eventId, question);
        if (count > 0) registry.addMembers(address(engine), toAdd);
        voter.openVote(address(engine), eventId, proposer);
        vm.stopBroadcast();

        require(voter.voteOf(address(engine), eventId).proposer == proposer, "Vote not open");
    }
}
